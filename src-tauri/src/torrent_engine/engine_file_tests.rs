use super::EngineFile;
use std::path::PathBuf;

#[test]
fn keeps_the_season_folder_in_the_path() {
    let relative: PathBuf = ["Show", "Season 02", "Episode 03.mkv"].iter().collect();
    let file = EngineFile::new(4, &relative, 42);
    assert_eq!(file.idx, 4);
    assert_eq!(file.name, "Episode 03.mkv");
    assert_eq!(file.path, "Show/Season 02/Episode 03.mkv");
    assert_eq!(file.length, 42);
}

#[test]
fn a_single_file_torrent_path_is_its_name() {
    let file = EngineFile::new(0, &PathBuf::from("Movie.2024.mkv"), 1);
    assert_eq!(file.name, "Movie.2024.mkv");
    assert_eq!(file.path, "Movie.2024.mkv");
}
