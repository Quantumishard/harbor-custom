use super::wait_while_progressing;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::Duration;

const WINDOW: Duration = Duration::from_millis(100);

/// A check that keeps advancing for several windows, like a long check of a large cached
/// file.
fn checking(
    bytes: &Arc<AtomicU64>,
    windows: u32,
) -> impl std::future::Future<Output = Result<(), String>> {
    let bytes = bytes.clone();
    async move {
        for _ in 0..windows * 4 {
            tokio::time::sleep(WINDOW / 4).await;
            bytes.fetch_add(1 << 20, Ordering::Relaxed);
        }
        Ok(())
    }
}

#[tokio::test]
async fn a_check_that_keeps_progressing_is_not_cut_off() {
    let bytes = Arc::new(AtomicU64::new(0));
    let result = wait_while_progressing(
        checking(&bytes, 5),
        || bytes.load(Ordering::Relaxed),
        WINDOW,
    )
    .await;
    assert_eq!(result, Ok(()));
}

#[tokio::test]
async fn a_stalled_check_times_out_after_one_window() {
    let started = tokio::time::Instant::now();
    let result =
        wait_while_progressing(std::future::pending::<Result<(), String>>(), || 0, WINDOW).await;
    assert_eq!(result, Err("torrent init timed out".to_string()));
    assert!(started.elapsed() < WINDOW * 3);
}

#[tokio::test]
async fn a_check_that_stops_progressing_times_out() {
    let bytes = Arc::new(AtomicU64::new(0));
    let stops = {
        let check = checking(&bytes, 2);
        async move {
            check.await?;
            std::future::pending::<Result<(), String>>().await
        }
    };
    let result = wait_while_progressing(stops, || bytes.load(Ordering::Relaxed), WINDOW).await;
    assert_eq!(result, Err("torrent init timed out".to_string()));
}

#[tokio::test]
async fn an_init_error_is_returned() {
    let result = wait_while_progressing(
        async { Err::<(), _>(anyhow::anyhow!("bad torrent")) },
        || 0,
        WINDOW,
    )
    .await;
    assert_eq!(result, Err("bad torrent".to_string()));
}
