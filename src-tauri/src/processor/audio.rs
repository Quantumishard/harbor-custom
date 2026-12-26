//! mpv's PCM sink discards packet timestamps. Carry the source sample index
//! through the same pipe as the samples it describes, even across track changes.
//! The third float is private to the relay and never reaches the stereo encoder.
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt};

// Downmix and resample before tagging. Store 22 bits in [0.25, 0.75) so every
// tick is exact in f32 and mpv-inserted silence (all zeroes) is unambiguous.
pub(super) const FILTER: &str = "lavfi=[aformat=sample_rates=48000:channel_layouts=stereo,aeval='val(0)|val(1)|mod(round(t*48000)+4194304,4194304)/8388608+0.25':c=2.1]";
const RATE: i64 = 48000;
const PERIOD: i64 = 1 << 22;
const STEREO: usize = 8;
const FRAME: usize = STEREO + 4;
const BLOCK: usize = 2048;

struct Timeline {
    next: i64,
    trimming: bool,
}

impl Timeline {
    fn append(&mut self, frame: &[u8], out: &mut Vec<u8>) {
        let tag = f32::from_le_bytes(frame[STEREO..].try_into().unwrap());
        if (0.25..0.75).contains(&tag) {
            let tick = ((tag - 0.25) * (2 * PERIOD) as f32).round() as i64;
            let delta = (tick - self.next + PERIOD / 2).rem_euclid(PERIOD) - PERIOD / 2;
            // Ignore millisecond container rounding. Once an overlap is
            // confirmed, discard it completely, even across pipe reads.
            const JITTER: i64 = RATE / 500;
            if delta.abs() > RATE {
                // A timestamp reset must not generate seconds of silence or
                // discard an entire track. Resume from the new time base.
                self.next = tick;
            } else if delta < -JITTER || (self.trimming && delta < 0) {
                self.trimming = true;
                return;
            } else if delta > JITTER {
                out.resize(out.len() + delta as usize * STEREO, 0);
                self.next += delta;
            }
        }
        self.trimming = false;
        out.extend_from_slice(&frame[..STEREO]);
        self.next = (self.next + 1).rem_euclid(PERIOD);
    }
}

pub(super) async fn relay(
    mut pcm: impl AsyncRead + Unpin,
    mut mux: impl AsyncWrite + Unpin,
    seek: f64,
) -> std::io::Result<()> {
    let mut timeline = Timeline {
        next: ((seek * RATE as f64).round() as i64).rem_euclid(PERIOD),
        trimming: false,
    };
    let mut buf = vec![0; BLOCK * FRAME];
    let mut out = Vec::with_capacity(BLOCK * STEREO);
    let mut carry = 0;
    loop {
        let n = pcm.read(&mut buf[carry..]).await?;
        if n == 0 {
            return if carry == 0 {
                Ok(())
            } else {
                Err(std::io::ErrorKind::UnexpectedEof.into())
            };
        }
        let len = carry + n;
        for frame in buf[..len].chunks_exact(FRAME) {
            timeline.append(frame, &mut out);
            if out.len() >= BLOCK * STEREO {
                mux.write_all(&out).await?;
                out.clear();
            }
        }
        mux.write_all(&out).await?;
        out.clear();
        carry = len % FRAME;
        buf.copy_within(len - carry..len, 0);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tagged(input: &mut Vec<u8>, times: std::ops::Range<i64>, sample: f32) {
        for t in times {
            let tag = 0.25 + t.rem_euclid(PERIOD) as f32 / (2 * PERIOD) as f32;
            for value in [sample, -sample, tag] {
                input.extend_from_slice(&value.to_le_bytes());
            }
        }
    }

    #[tokio::test]
    async fn switches_preserve_source_time_across_reads_and_clock_wraps() {
        let start = 3 * PERIOD - 300;
        let mut input = Vec::new();
        tagged(&mut input, start..start + 600, 0.25);
        // 104 ms missing on the first switch, then a 100 ms overlap.
        tagged(&mut input, start + 5592..start + 11592, 0.5);
        tagged(&mut input, start + 6792..start + 12192, 0.75);
        let (mut writer, pcm) = tokio::io::duplex(493);
        let mut output = Vec::new();
        let ((), result) = tokio::join!(
            async move { writer.write_all(&input).await.unwrap() },
            relay(pcm, &mut output, start as f64 / RATE as f64),
        );
        result.unwrap();
        assert_eq!(output.len(), 12192 * STEREO);
        for (i, frame) in output.chunks_exact(STEREO).enumerate() {
            let sample: f32 = match i {
                0..600 => 0.25,
                600..5592 => {
                    assert_eq!(frame, [0; STEREO]);
                    continue;
                }
                5592..11592 => 0.5,
                _ => 0.75,
            };
            assert_eq!(frame[..4], sample.to_le_bytes());
            assert_eq!(frame[4..], (-sample).to_le_bytes());
        }
    }

    #[tokio::test]
    async fn ignores_packet_rounding_and_never_emits_a_partial_frame() {
        let mut input = vec![0; FRAME];
        tagged(&mut input, 49..529, 0.5);
        tagged(&mut input, 433..913, 0.25);
        input.extend([1; FRAME - 1]);
        let mut output = Vec::new();
        let error = relay(&input[..], &mut output, 0.).await.unwrap_err();
        assert_eq!(error.kind(), std::io::ErrorKind::UnexpectedEof);
        assert_eq!(output.len(), 961 * STEREO);
    }
}
