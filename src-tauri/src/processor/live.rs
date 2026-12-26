//! The optional Windows test script builds a synthetic SDR/FFV1 + FLAC + ASS fixture.
//! Other platforms can point HARBOR_PROCESSOR_FIXTURE at the same directory.
use super::*;

async fn sample_server(data: Vec<u8>) -> (String, tokio::task::JoinHandle<()>) {
    use axum::{
        body::{Body, Bytes},
        http::{header, HeaderMap, StatusCode},
        routing::get,
        Router,
    };
    let sample = Bytes::from(data);
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}/sample.mkv", listener.local_addr().unwrap());
    let router = Router::new().route(
        "/sample.mkv",
        get(move |headers: HeaderMap| async move {
            let mut reply = axum::http::Response::builder().header(header::ACCEPT_RANGES, "bytes");
            let mut from = 0;
            if let Some(range) = headers.get(header::RANGE) {
                from = range
                    .to_str()
                    .unwrap()
                    .strip_prefix("bytes=")
                    .unwrap()
                    .split('-')
                    .next()
                    .unwrap()
                    .parse::<usize>()
                    .unwrap();
                if from >= sample.len() {
                    return reply
                        .status(StatusCode::RANGE_NOT_SATISFIABLE)
                        .body(Body::empty())
                        .unwrap();
                }
                reply = reply.status(StatusCode::PARTIAL_CONTENT).header(
                    header::CONTENT_RANGE,
                    format!("bytes {from}-{}/{}", sample.len() - 1, sample.len()),
                );
            }
            reply.body(Body::from(sample.slice(from..))).unwrap()
        }),
    );
    let listener = tokio::spawn(async move { axum::serve(listener, router).await.unwrap() });
    (url, listener)
}

#[tokio::test]
#[ignore = "requires processor hardware, FFmpeg, and a local reference clip"]
async fn captioned_hdr() {
    let root = std::path::PathBuf::from(std::env::var_os("HARBOR_PROCESSOR_FIXTURE").unwrap());
    let (url, listener) = sample_server(std::fs::read(root.join("sample.mkv")).unwrap()).await;
    let url = url.as_str();
    let data: Value =
        serde_json::from_slice(&std::fs::read(root.join("cues.json")).unwrap()).unwrap();
    let timings = serde_json::from_value(data["cues"].clone()).unwrap();
    let start = std::time::Instant::now();
    let probe = cast_transcode::probe_input(url, &HashMap::new(), INPUT_LIMITS)
        .await
        .unwrap();
    let ass = captions::extract(url, probe.subtitles[0].index)
        .await
        .unwrap();
    assert!(ass.contains("Dialogue:"));
    let result = captions::align(url, timings, probe.duration as f32, 0., 0)
        .await
        .unwrap()
        .expect("audio sync");
    println!(
        "Sync {:?} {} {} {}",
        start.elapsed(),
        result.offset_sec,
        result.ratio,
        result.confidence
    );
    assert!((result.offset_sec - 1.75).abs() < 0.45);
    let settings = Picture {
        width: 1920,
        height: 1080,
        hdr: true,
        boost: true,
        contrast: 18,
        saturation: 12,
        shaders: [
            "Anime4K_Clamp_Highlights",
            "Anime4K_Restore_CNN_M",
            "Anime4K_Upscale_CNN_x2_M",
            "Anime4K_AutoDownscalePre_x2",
            "Anime4K_AutoDownscalePre_x4",
            "Anime4K_Upscale_CNN_x2_S",
        ]
        .map(|s| format!("anime4k/{s}.glsl"))
        .to_vec(),
        ..Default::default()
    };
    let shader = picture::shader_source(&root, &settings.shaders).unwrap();
    let caps = cast_transcode::caps().await;
    #[cfg(not(windows))]
    let binary = Some(picture::full_ffmpeg(&caps).await.unwrap());
    #[cfg(windows)]
    let binary = None;
    let mut plan =
        picture::plan(probe.video.as_ref().unwrap(), &settings, &caps, true, false).unwrap();
    assert!(plan.hls_fmp4);
    #[cfg(not(windows))]
    assert!(plan
        .output
        .iter()
        .any(|arg| arg.contains("inverse_tonemapping=1")
            && arg.contains("custom_shader_path=picture.glsl")));
    let caption = captions::Caption {
        ass,
        embedded_index: None,
        ratio: result.ratio.into(),
        offset: result.offset_sec.into(),
    };
    #[cfg(not(windows))]
    caption.apply(&mut plan, 0.).unwrap();
    #[cfg(windows)]
    let renderer =
        render::Render::prepare(&mut plan, &probe, &settings, Some(&caption), 0, caps.nvenc)
            .unwrap();
    let job = CastJob {
        url: url.to_string(),
        headers: HashMap::new(),
        seek_sec: 0.,
        fast_seek: false,
        plan,
        stats: Default::default(),
        duration_sec: Some(probe.duration),
    };
    let server = sessions();
    let id = server
        .register_pipeline(
            job,
            shader.as_deref(),
            Some(&caption.ass),
            binary,
            #[cfg(windows)]
            Some(renderer),
        )
        .await
        .unwrap();
    assert!(server.ready(&id).await);
    let dir = std::env::temp_dir().join(format!("harbor-hls-{id}"));
    println!("First playable segment {:?}", start.elapsed());
    for _ in 0..900 {
        if std::fs::read_to_string(dir.join("playlist.m3u8"))
            .unwrap_or_default()
            .contains("#EXT-X-ENDLIST")
        {
            break;
        }
        tokio::time::sleep(Duration::from_millis(200)).await;
    }
    let target = root.join("encoded");
    std::fs::create_dir_all(&target).unwrap();
    for entry in std::fs::read_dir(&dir).unwrap() {
        let file = entry.unwrap();
        if matches!(
            file.path().extension().and_then(|s| s.to_str()),
            Some("mp4" | "m4s" | "m3u8")
        ) {
            std::fs::copy(file.path(), target.join(file.file_name())).unwrap();
        }
    }
    server.stop_session(&id).await;
    listener.abort();
    println!(
        "Encoded {} seconds in {:?}",
        probe.duration,
        start.elapsed()
    );
    assert!(std::fs::read_to_string(target.join("playlist.m3u8"))
        .unwrap()
        .contains("#EXT-X-ENDLIST"));
}

#[cfg(windows)]
#[tokio::test]
#[ignore = "requires Windows libmpv, NVENC and FFmpeg with lavfi"]
async fn switch_audio() {
    // A flash and a tone start together every second. Measure them in the
    // encoded stream so a successful language change can't hide A/V drift.
    let ffmpeg = crate::transcode::locate_ffmpeg().unwrap();
    let mut generate = cast_transcode::quiet_command(&ffmpeg);
    generate.args([
        "-v",
        "error",
        "-f",
        "lavfi",
        "-i",
        "color=black:s=640x360:r=24,negate=enable='between(mod(n,24),12,14)'",
        "-f",
        "lavfi",
        "-i",
        "sine=frequency=440:sample_rate=48000,aeval='if(lt(mod(t,1),0.5),0,val(0))'",
        "-f",
        "lavfi",
        "-i",
        "sine=frequency=880:sample_rate=44100,aeval='if(lt(mod(t,1),0.5),0,val(0))'",
        "-map",
        "0:v",
        "-map",
        "1:a",
        "-map",
        "2:a",
        "-c:v",
        "mpeg4",
        "-c:a:0",
        "flac",
        "-c:a:1",
        "aac",
        "-metadata:s:a:0",
        "language=eng",
        "-metadata:s:a:1",
        "language=jpn",
        "-metadata:s:a:1",
        "title=Other",
        "-t",
        "18",
        "-f",
        "matroska",
        "pipe:1",
    ]);
    let data = crate::process_output::output(generate, Duration::from_secs(30))
        .await
        .unwrap();
    assert!(
        data.status.success(),
        "{}",
        String::from_utf8_lossy(&data.stderr)
    );
    let (url, listener) = sample_server(data.stdout).await;
    let probe = cast_transcode::probe_input(&url, &HashMap::new(), INPUT_LIMITS)
        .await
        .unwrap();
    assert_eq!(probe.audio.len(), 2);
    assert_eq!(probe.audio[1].title.as_deref(), Some("Other"));
    let caps = cast_transcode::caps().await;
    let picture = Picture {
        width: 1280,
        height: 720,
        hdr: true,
        boost: true,
        ..Default::default()
    };
    let prepare = |index| {
        let mut plan =
            picture::plan(probe.video.as_ref().unwrap(), &picture, &caps, true, false).unwrap();
        let mut renderer = render::Render::prepare(
            &mut plan,
            &probe,
            &picture,
            None,
            audio_ordinal(&probe, Some(index)).unwrap(),
            true,
        )
        .unwrap();
        renderer.short_segments = true;
        (plan, renderer)
    };
    let (plan, renderer) = prepare(1);
    let job = CastJob {
        url,
        seek_sec: 0.,
        fast_seek: false,
        plan,
        headers: Default::default(),
        stats: Default::default(),
        duration_sec: Some(18.),
    };
    let server = sessions();
    let id = server
        .register_pipeline(job, None, None, None, Some(renderer))
        .await
        .unwrap();
    let control = server.processor_control(&id).await.unwrap();
    let dir = std::env::temp_dir().join(format!("harbor-hls-{id}"));
    let playlist = dir.join("playlist.m3u8");
    for (position, track) in [(0., 2), (6., 1)] {
        control.progress(position, false, Some(5.)).unwrap();
        let segment = dir.join(format!("seg{:05}.m4s", (position * 2.) as usize + 7));
        tokio::time::timeout(Duration::from_secs(25), async {
            while !segment.is_file() {
                tokio::time::sleep(Duration::from_millis(50)).await;
            }
        })
        .await
        .unwrap();
        control.apply(&prepare(track).1, None, None).await.unwrap();
    }
    control.progress(14., false, Some(6.)).unwrap();
    tokio::time::timeout(Duration::from_secs(25), async {
        while !std::fs::read_to_string(&playlist)
            .unwrap_or_default()
            .contains("#EXT-X-ENDLIST")
        {
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
    })
    .await
    .unwrap();
    let mut decode = cast_transcode::quiet_command(&ffmpeg);
    decode
        .args(["-v", "error", "-i"])
        .arg(&playlist)
        .args(["-vn", "-ar", "8000", "-ac", "1", "-f", "s16le", "pipe:1"]);
    let data = crate::process_output::output(decode, Duration::from_secs(20))
        .await
        .unwrap();
    let mut video = cast_transcode::quiet_command(&ffmpeg);
    video.args(["-v", "error", "-i"]).arg(&playlist).args([
        "-an",
        "-vf",
        "scale=1:1,format=gray",
        "-fps_mode",
        "passthrough",
        "-f",
        "rawvideo",
        "pipe:1",
    ]);
    let frames = crate::process_output::output(video, Duration::from_secs(20))
        .await
        .unwrap();
    server.stop_session(&id).await;
    assert!(
        frames.status.success(),
        "{}",
        String::from_utf8_lossy(&frames.stderr)
    );
    listener.abort();
    assert!(
        data.status.success(),
        "{}",
        String::from_utf8_lossy(&data.stderr)
    );
    let pcm: Vec<_> = data
        .stdout
        .chunks_exact(2)
        .map(|b| i16::from_le_bytes([b[0], b[1]]))
        .collect();
    let mut baseline = None;
    for (second, hz) in [(2, 440), (8, 880), (15, 440)] {
        let flash = frames.stdout[second * 24..(second + 1) * 24]
            .iter()
            .position(|&y| y > 80)
            .expect("missing flash");
        let tone = pcm[second * 8000 + 2000..(second + 1) * 8000]
            .iter()
            .position(|s| s.unsigned_abs() > 800)
            .expect("missing tone")
            + 2000;
        let offset = tone as f64 / 8000. - flash as f64 / 24.;
        println!("{second}s: audio minus video {:.2} ms", offset * 1000.);
        // Raw decoding includes a fixed AAC encoder delay.
        assert!(offset.abs() < 0.05);
        assert!((offset - *baseline.get_or_insert(offset)).abs() < 0.01);
        let cycles = pcm[second * 8000 + 5200..second * 8000 + 7200]
            .windows(2)
            .filter(|v| v[0] < 0 && v[1] >= 0)
            .count();
        assert!(
            cycles.abs_diff(hz / 4) < 3,
            "{second}s: {cycles} cycles per 250 ms"
        );
    }
}

#[cfg(windows)]
#[tokio::test]
#[ignore = "requires Windows libmpv and FFmpeg with lavfi and libx264"]
async fn sdr_starts() {
    let ffmpeg = crate::transcode::locate_ffmpeg().unwrap();
    let mut generate = cast_transcode::quiet_command(&ffmpeg);
    generate.args(
        "-v error -f lavfi -i testsrc2=s=1920x1080:r=24000/1001 -f lavfi -i sine=r=48000 -t 20 \
         -c:v libx264 -preset ultrafast -pix_fmt yuv420p10le -c:a flac -f matroska pipe:1"
            .split_whitespace(),
    );
    let data = crate::process_output::output(generate, Duration::from_secs(30))
        .await
        .unwrap();
    assert!(data.status.success());
    let (url, listener) = sample_server(data.stdout).await;
    let probe = cast_transcode::probe_input(&url, &HashMap::new(), INPUT_LIMITS)
        .await
        .unwrap();
    let caps = cast_transcode::caps().await;
    let picture = Picture::default();
    for cpu in [false, true] {
        let mut plan =
            picture::plan(probe.video.as_ref().unwrap(), &picture, &caps, true, cpu).unwrap();
        let renderer =
            render::Render::prepare(&mut plan, &probe, &picture, None, 0, false).unwrap();
        let job = CastJob {
            url: url.clone(),
            seek_sec: 4.,
            fast_seek: false,
            plan,
            headers: Default::default(),
            stats: Default::default(),
            duration_sec: Some(probe.duration),
        };
        let server = sessions();
        let id = server
            .register_pipeline(job, None, None, None, Some(renderer))
            .await
            .unwrap();
        let ready = server.ready(&id).await;
        server.stop_session(&id).await;
        assert!(ready, "no segments, cpu={cpu}");
    }
    listener.abort();
}
