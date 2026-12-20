from __future__ import annotations

import subprocess
from pathlib import Path


class TranscodeError(Exception):
    pass


def _run(cmd: list[str]) -> None:
    result = subprocess.run(cmd, capture_output=True, text=True)
    if result.returncode != 0:
        raise TranscodeError(result.stderr[-2000:] or "ffmpeg failed")


def _scale(short_side: int) -> str:
    """Fit the shorter side, so a video filmed upright keeps the same detail as one filmed sideways.
    A smaller video keeps its size."""
    width = f"if(gt(iw,ih),-2,min({short_side},trunc(iw/2)*2))"
    height = f"if(gt(iw,ih),min({short_side},trunc(ih/2)*2),-2)"
    return f"scale=w='{width}':h='{height}',format=yuv420p"


# A phone writes where and when a video was filmed into the file. None of it belongs in a public copy.
_NO_METADATA = ["-map_metadata", "-1", "-map_chapters", "-1"]


def _still(input_path: Path, output: Path, width: int) -> None:
    """A frame from one second in, past a black start. A shorter video gives its first frame."""
    for start in ("1", "0"):
        _run(
            [
                "ffmpeg",
                "-y",
                "-ss",
                start,
                "-i",
                str(input_path),
                "-frames:v",
                "1",
                "-vf",
                f"scale={width}:-1",
                "-c:v",
                "libwebp",
                "-quality",
                "80",
                *_NO_METADATA,
                str(output),
            ]
        )
        if output.is_file() and output.stat().st_size:
            return
    raise TranscodeError("no picture in the video")


def transcode_video(input_path: Path, output_dir: Path) -> dict[str, Path]:
    output_dir.mkdir(parents=True, exist_ok=True)
    outputs = {
        "1080p": output_dir / "1080p.mp4",
        "720p": output_dir / "720p.mp4",
        "480p": output_dir / "480p.mp4",
        "poster": output_dir / "poster.webp",
        "thumb": output_dir / "thumb.webp",
    }

    _run(
        [
            "ffmpeg",
            "-y",
            "-i",
            str(input_path),
            "-filter_complex",
            "[0:v:0]split=3[v1][v2][v3];"
            f"[v1]{_scale(1080)}[v1out];"
            f"[v2]{_scale(720)}[v2out];"
            f"[v3]{_scale(480)}[v3out]",
            "-map",
            "[v1out]",
            "-map",
            "0:a:0?",
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "23",
            "-maxrate",
            "6M",
            "-bufsize",
            "12M",
            "-c:a",
            "aac",
            "-b:a",
            "128k",
            "-movflags",
            "+faststart",
            *_NO_METADATA,
            str(outputs["1080p"]),
            "-map",
            "[v2out]",
            "-map",
            "0:a:0?",
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "24",
            "-maxrate",
            "3M",
            "-bufsize",
            "6M",
            "-c:a",
            "aac",
            "-b:a",
            "128k",
            "-movflags",
            "+faststart",
            *_NO_METADATA,
            str(outputs["720p"]),
            "-map",
            "[v3out]",
            "-map",
            "0:a:0?",
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "25",
            "-maxrate",
            "1.5M",
            "-bufsize",
            "3M",
            "-c:a",
            "aac",
            "-b:a",
            "96k",
            "-movflags",
            "+faststart",
            *_NO_METADATA,
            str(outputs["480p"]),
        ]
    )

    _still(input_path, outputs["poster"], 800)
    _still(input_path, outputs["thumb"], 400)

    return outputs
