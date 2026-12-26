# Use Windows PowerShell with Python 3, full FFmpeg with Vulkan and libplacebo,
# and the Anime4K pack installed by Harbor. Runs without the TV.
$ErrorActionPreference = "Stop"
$repo = Split-Path -Parent $PSScriptRoot
$qa = Join-Path ([IO.Path]::GetTempPath()) ("harbor-video-" + [guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Path $qa | Out-Null
Copy-Item -Recurse -LiteralPath (Join-Path $env:APPDATA "app.harbor/anime4k") -Destination $qa
Push-Location $qa
try {
Add-Type -AssemblyName System.Speech
$s=[System.Speech.Synthesis.SpeechSynthesizer]::new()
$lines=@('Harbor is playing a test film.','The lighthouse is over the hill.','Watch the waves.','Have you seen the blue ship?','We leave in the morning.','One more time.','The sky is clear tonight.','Now follow the light.','Look over there.','That is the signal we were waiting for.','Can you hear the ocean?','Our ship is coming home.')
$lines|ConvertTo-Json|Set-Content -Encoding utf8 lines.json
for($i=0;$i -lt $lines.Length;$i++){$s.SetOutputToWaveFile((Join-Path $qa "$i.wav"));$s.Speak($lines[$i]);$s.SetOutputToNull()};$s.Dispose()
@'
import wave,json,random
lines=json.load(open("lines.json",encoding="utf-8-sig"))
r=random.Random(26)
cues=[]
def stamp(s):return "0:%02d:%05.2f"%(int(s/60),s%60)
ass="""[Script Info]
ScriptType: v4.00+
PlayResX: 1280
PlayResY: 720
[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Harbor,Arial,52,&H0000CCFF,&H00FFFFFF,&H00151A25,&H88000000,-1,0,0,0,100,100,0,0,1,4,2,2,12,12,70,1
[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""
with wave.open("speech.wav","wb") as w:
 for i in range(36):
  idx=i%len(lines)
  with wave.open(str(idx)+'.wav') as v:
   if i==0:w.setparams(v.getparams())
   sr=w.getframerate()
   w.writeframes(bytes(int(sr*(r.uniform(.4,2.7) if i else 4))*2))
   start=w.getnframes()/sr
   w.writeframes(v.readframes(v.getnframes()))
   end=w.getnframes()/sr-.22
   cues.append([round(start-1.75,3),round(end-1.75,3)])
   ass+="Dialogue: 0,"+stamp(start-1.75)+","+stamp(end-1.75)+r",Harbor,,0,0,0,,{\fad(100,100)\i1}"+lines[idx]+"\n"
 duration=w.getnframes()/sr
open("captions.ass","w").write(ass)
json.dump(dict(cues=cues,duration=duration),open("cues.json","w"))
print(duration)
'@ | python
if ($LASTEXITCODE -ne 0) { throw 'Cue generation failed' }
ffmpeg -hide_banner -v error -y -f lavfi -i "testsrc2=size=640x360:rate=24" -i speech.wav -i captions.ass -map 0:v -map 1:a -map 2:s -c:v ffv1 -colorspace bt709 -color_trc bt709 -color_primaries bt709 -c:a flac -c:s ass -metadata:s:s:0 language=eng -shortest sample.mkv
if ($LASTEXITCODE -ne 0) { throw "Fixture generation failed" }
} finally { Pop-Location }

$oldPath = $env:PATH
$oldFixture = $env:HARBOR_PROCESSOR_FIXTURE
try {
    $env:HARBOR_PROCESSOR_FIXTURE = $qa
    $env:PATH = (Join-Path $repo "src-tauri/libmpv") + ";" + $env:PATH
    cargo test --manifest-path (Join-Path $repo "src-tauri/Cargo.toml") --features silero-vad --lib processor::live::captioned_hdr -- --ignored --nocapture --test-threads=1
    if ($LASTEXITCODE -ne 0) { throw "Processor test failed" }
    ffprobe -v error -show_entries stream=codec_name,pix_fmt,color_space,color_transfer,color_primaries -of compact (Join-Path $qa "encoded/playlist.m3u8")
    if ($LASTEXITCODE -ne 0) { throw "Could not read the processed clip" }
    Write-Output "Source and processed clips are in $qa"
} finally {
    $env:HARBOR_PROCESSOR_FIXTURE = $oldFixture
    $env:PATH = $oldPath
}
