use serde::Serialize;
use std::fs;
use tauri::{AppHandle, Manager};

/// Plain-text sample — no styling of its own, so every subtitle appearance
/// setting applies to it. Spans far past the preview video's own length
/// (which loops anyway) so the line is always on screen.
const SAMPLE_SRT: &str = "1
00:00:00,000 --> 99:00:00,000
Like this, the dog ran across the yard.
And then it stopped to look back at us.
";

/// Styled sample with its own font, color, outline and a separately
/// positioned "sign" line — what an anime-style ASS track looks like, so
/// the ass_override modes have something visible to override (and, with
/// "force", a positioning tag to fight).
const SAMPLE_ASS: &str = "[Script Info]
ScriptType: v4.00+
PlayResX: 1920
PlayResY: 1080
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Georgia,72,&H0000E1FF,&H000000FF,&H00401010,&H80000000,0,1,0,0,100,100,0,0,1,4,2,2,60,60,50,1
Style: Sign,Arial,54,&H00FFFFFF,&H000000FF,&H00000000,&H00000000,1,0,0,0,100,100,2,0,1,3,0,8,60,60,60,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Dialogue: 0,0:00:00.00,99:00:00.00,Default,,0,0,0,,Like this, the dog ran across the yard.\\NAnd then it stopped to look back at us.
Dialogue: 0,0:00:00.00,99:00:00.00,Sign,,0,0,0,,{\\pos(960,140)}A sign, positioned by the subtitle itself
";

#[derive(Serialize)]
pub struct SubtitlePreviewFiles {
    srt_path: String,
    ass_path: String,
}

/// Writes the sample subtitle files the subtitle preview screen loads into
/// mpv (sub-add), and returns their paths. Real files rather than inline
/// `memory://` data, since sub-add's handling of that protocol varies by
/// mpv build — a local path always works. Rewritten every call (they're
/// tiny), so a changed sample ships with the next app version unattended.
#[tauri::command(async)]
pub fn prepare_subtitle_preview(app: AppHandle) -> Result<SubtitlePreviewFiles, String> {
    let dir = app
        .path()
        .app_cache_dir()
        .map_err(|e| format!("could not resolve app cache directory: {e}"))?
        .join("subtitle-preview");
    fs::create_dir_all(&dir).map_err(|e| format!("could not create preview directory: {e}"))?;
    let srt = dir.join("sample.srt");
    let ass = dir.join("sample.ass");
    fs::write(&srt, SAMPLE_SRT).map_err(|e| format!("could not write sample.srt: {e}"))?;
    fs::write(&ass, SAMPLE_ASS).map_err(|e| format!("could not write sample.ass: {e}"))?;
    Ok(SubtitlePreviewFiles {
        srt_path: srt.to_string_lossy().into_owned(),
        ass_path: ass.to_string_lossy().into_owned(),
    })
}
