use std::{io::Write, path::Path, sync::Arc, time::Duration};

use bytes::Bytes;
use tempfile::TempDir;

use crate::{
    api::TorrentIdOrHash, create_torrent, dht::Id20,
    tests::test_util::create_new_file_with_random_content, AddTorrent, AddTorrentOptions,
    CreateTorrentOptions, ManagedTorrent, Session, SessionOptions, SessionPersistenceConfig,
};

const PIECE_LEN: usize = 64 * 1024;
const FILE_LEN: usize = 32 * PIECE_LEN;
/// How much of the movie the first play downloaded: its first pieces.
const PLAYED_PIECES: usize = 4;

async fn session(cache: &TempDir) -> Arc<Session> {
    Session::new_with_opts(
        cache.path().to_path_buf(),
        SessionOptions {
            disable_dht: true,
            disable_dht_persistence: true,
            dht_config: None,
            persistence: Some(SessionPersistenceConfig::Json {
                folder: Some(cache.path().to_path_buf()),
            }),
            fastresume: true,
            listen_port_range: None,
            enable_upnp_port_forwarding: false,
            ..Default::default()
        },
    )
    .await
    .unwrap()
}

/// Adds the torrent paused, the way a stream is added (`skip_initial_check`) or with a full check.
async fn add(
    session: &Arc<Session>,
    torrent: Bytes,
    skip_initial_check: bool,
) -> Arc<ManagedTorrent> {
    let handle = session
        .add_torrent(
            AddTorrent::TorrentFileBytes(torrent),
            Some(AddTorrentOptions {
                overwrite: true,
                paused: true,
                skip_initial_check,
                ..Default::default()
            }),
        )
        .await
        .unwrap()
        .into_handle()
        .unwrap();
    tokio::time::timeout(Duration::from_secs(30), handle.wait_until_initialized())
        .await
        .unwrap()
        .unwrap();
    handle
}

fn movie() -> (TempDir, std::path::PathBuf) {
    let source = TempDir::with_prefix("rqbit_resume_source").unwrap();
    let movie = source.path().join("movie.bin");
    create_new_file_with_random_content(&movie, FILE_LEN);
    (source, movie)
}

/// The cache after a first play that downloaded the first pieces: a full-length sparse file with
/// only those pieces written (librqbit sets every selected file to its full length on the first
/// add), and the have-pieces bitfield for them.
async fn cache_after_first_play(movie: &Path) -> (TempDir, Arc<Session>, Bytes, Id20) {
    let torrent = create_torrent(
        movie,
        CreateTorrentOptions {
            name: None,
            piece_length: Some(PIECE_LEN as u32),
        },
    )
    .await
    .unwrap();
    let info_hash = torrent.info_hash();
    let torrent = torrent.as_bytes().unwrap();

    let cache = TempDir::with_prefix("rqbit_resume_cache").unwrap();
    let played = &std::fs::read(movie).unwrap()[..PLAYED_PIECES * PIECE_LEN];
    let mut cached = std::fs::File::create(cache.path().join("movie.bin")).unwrap();
    cached.write_all(played).unwrap();
    cached.set_len(FILE_LEN as u64).unwrap();
    drop(cached);

    // A full check records what the first play had in the bitfield, as the download did.
    let session = session(&cache).await;
    let first = add(&session, torrent.clone(), false).await;
    assert_eq!(
        first.stats().progress_bytes,
        (PLAYED_PIECES * PIECE_LEN) as u64
    );
    drop(first);
    (cache, session, torrent, info_hash)
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn closed_stream_resumes_from_what_is_cached() {
    let (_source, movie) = movie();
    let (cache, session, torrent, info_hash) = cache_after_first_play(&movie).await;

    // The player closes: the torrent leaves the session and its file stays.
    session
        .delete(TorrentIdOrHash::Hash(info_hash), false)
        .await
        .unwrap();
    assert!(cache.path().join(format!("{info_hash:?}.bitv")).exists());

    // Played again as a stream (no initial check), it must start from the cached pieces instead
    // of downloading them again.
    let again = add(&session, torrent, true).await;
    let stats = again.stats();
    assert_eq!(stats.total_bytes, FILE_LEN as u64);
    assert_eq!(stats.progress_bytes, (PLAYED_PIECES * PIECE_LEN) as u64);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn deleting_the_files_deletes_the_bitfield() {
    let (_source, movie) = movie();
    let (cache, session, torrent, info_hash) = cache_after_first_play(&movie).await;

    session
        .delete(TorrentIdOrHash::Hash(info_hash), true)
        .await
        .unwrap();
    assert!(!cache.path().join("movie.bin").exists());
    assert!(!cache.path().join(format!("{info_hash:?}.bitv")).exists());

    let again = add(&session, torrent, true).await;
    assert_eq!(again.stats().progress_bytes, 0);
}

/// The kept bitfield must not vouch for a cached file that changed after the close: the sweep can
/// delete a torrent's files while its `.bitv` stays, and another release can overwrite a file of
/// the same name. The stream must start from nothing instead of playing those bytes.
async fn resumes_from_nothing_when_the_cached_file_changed(change: impl FnOnce(&Path)) {
    let (_source, movie) = movie();
    let (cache, session, torrent, info_hash) = cache_after_first_play(&movie).await;

    session
        .delete(TorrentIdOrHash::Hash(info_hash), false)
        .await
        .unwrap();
    assert!(cache.path().join(format!("{info_hash:?}.bitv")).exists());
    change(&cache.path().join("movie.bin"));

    let again = add(&session, torrent, true).await;
    assert_eq!(again.stats().progress_bytes, 0);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn a_deleted_cached_file_resumes_from_nothing() {
    resumes_from_nothing_when_the_cached_file_changed(|file| std::fs::remove_file(file).unwrap())
        .await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn an_overwritten_cached_file_resumes_from_nothing() {
    resumes_from_nothing_when_the_cached_file_changed(|file| {
        std::fs::remove_file(file).unwrap();
        create_new_file_with_random_content(file, FILE_LEN);
    })
    .await;
}
