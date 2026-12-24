"""
MediaVault Universal Video Downloader - Python Extraction Engine
Compatible with Vercel Python Serverless Functions and local execution.
"""
from http.server import BaseHTTPRequestHandler
import json
import os
import sys
import re
import shutil
import tempfile

try:
    import yt_dlp
except ImportError:
    yt_dlp = None


def get_cookie_file():
    """
    Checks for cookies.txt in environment variables or filesystem.
    """
    cookie_env = (
        os.environ.get('YT_COOKIES') or
        os.environ.get('YOUTUBE_COOKIES') or
        os.environ.get('COOKIES_TXT')
    )
    if cookie_env and cookie_env.strip():
        try:
            tf = tempfile.NamedTemporaryFile(mode='w', delete=False, suffix='.txt', encoding='utf-8')
            tf.write(cookie_env.strip())
            tf.close()
            return tf.name
        except Exception:
            pass

    candidates = [
        os.path.join(os.getcwd(), 'cookies.txt'),
        os.path.join(os.getcwd(), 'api', 'cookies.txt'),
        os.path.join(os.path.dirname(__file__), 'cookies.txt'),
    ]
    for path in candidates:
        if os.path.exists(path) and os.path.getsize(path) > 0:
            return path

    return None


def format_duration(seconds):
    if not seconds or seconds <= 0:
        return '0:00'
    hrs = int(seconds // 3600)
    mins = int((seconds % 3600) // 60)
    secs = int(seconds % 60)
    if hrs > 0:
        return f"{hrs}:{mins:02d}:{secs:02d}"
    return f"{mins}:{secs:02d}"


def format_bytes(bytes_count):
    if not bytes_count or bytes_count <= 0:
        return 'Unknown size'
    units = ['B', 'KB', 'MB', 'GB']
    size = float(bytes_count)
    unit_idx = 0
    while size >= 1024 and unit_idx < len(units) - 1:
        size /= 1024.0
        unit_idx += 1
    return f"{size:.1f} {units[unit_idx]}"


def is_storyboard_format(fmt):
    return (
        fmt.get('ext') == 'mhtml'
        or fmt.get('protocol') == 'mhtml'
        or fmt.get('vcodec') == 'images'
    )


def parse_dimensions(fmt):
    w = fmt.get('width') or 0
    h = fmt.get('height') or 0
    if (not w or not h) and fmt.get('resolution'):
        m = re.match(r'^(\d+)x(\d+)$', str(fmt.get('resolution')).strip().lower())
        if m:
            w = w or int(m.group(1))
            h = h or int(m.group(2))
    return w, h


def score_audio_stream(fmt):
    fmt_id = str(fmt.get('format_id') or '').lower()
    note = str(fmt.get('format_note') or '').lower()
    # Prefer original non-DRC, non-dubbed streams with highest bitrate & sample rate
    not_drc = 0 if ('drc' in fmt_id or 'drc' in note) else 1
    lang_pref = fmt.get('language_preference')
    primary_lang = 1 if (lang_pref is None or lang_pref >= 0) else 0
    bitrate = fmt.get('abr') or fmt.get('tbr') or 0
    sample_rate = fmt.get('asr') or 0
    channels = fmt.get('audio_channels') or 2
    return (primary_lang, not_drc, bitrate, sample_rate, channels)


def score_video_stream(fmt, quality_edge):
    fps = fmt.get('fps') or 0
    high_fps = 1 if fps >= 50 else 0
    w, h = parse_dimensions(fmt)
    pixels = w * h
    protocol = str(fmt.get('protocol') or '').lower()
    is_direct_https = 0 if 'm3u8' in protocol else 1
    bitrate = fmt.get('tbr') or fmt.get('vbr') or 0
    is_mp4_compat = 1 if fmt.get('ext') == 'mp4' else 0
    # Prioritize 60fps+ high frame rates, then resolution, then direct HTTPS over HLS, then bitrate
    return (high_fps, fps, quality_edge, pixels, is_direct_https, bitrate, is_mp4_compat)


def has_playable_formats(raw):
    if not raw:
        return False
    if raw.get('url'):
        return True
    for f in (raw.get('formats') or []):
        if is_storyboard_format(f):
            continue
        if f.get('vcodec') != 'none' or f.get('acodec') not in (None, 'none'):
            return True
    return False


def map_raw_to_metadata(raw, video_url):
    duration = raw.get('duration') or 0
    width = raw.get('width') or 0
    height = raw.get('height') or 0
    aspect_ratio = raw.get('aspect_ratio') or (width / height if width and height else 1.78)

    is_vertical = bool(
        (height and width and height > width) or
        (aspect_ratio and aspect_ratio < 1) or
        '/shorts/' in video_url or
        '/reel/' in video_url or
        'tiktok.com' in video_url
    )

    raw_formats = [
        f for f in (raw.get('formats') or [])
        if not is_storyboard_format(f)
    ]

    # Support single-stream direct URLs where yt-dlp omits `formats`
    if not raw_formats and raw.get('url'):
        raw_formats = [{
            'format_id': raw.get('format_id') or 'best',
            'ext': raw.get('ext') or 'mp4',
            'width': raw.get('width'),
            'height': raw.get('height'),
            'fps': raw.get('fps'),
            'vcodec': raw.get('vcodec'),
            'acodec': raw.get('acodec'),
            'filesize': raw.get('filesize'),
            'filesize_approx': raw.get('filesize_approx'),
            'tbr': raw.get('tbr'),
            'url': raw.get('url'),
        }]

    quality_targets = [
        {'label': '8K', 'dim_cap': 4320, 'name': '4320p (8K UHD)'},
        {'label': '4K', 'dim_cap': 2160, 'name': '2160p (4K UHD)'},
        {'label': '2K', 'dim_cap': 1440, 'name': '1440p (2K QHD)'},
        {'label': '1080p', 'dim_cap': 1080, 'name': '1080p (Full HD)'},
        {'label': '720p', 'dim_cap': 720, 'name': '720p (HD)'},
        {'label': '480p', 'dim_cap': 480, 'name': '480p (SD)'},
        {'label': '360p', 'dim_cap': 360, 'name': '360p (Data Saver)'},
        {'label': '240p', 'dim_cap': 240, 'name': '240p (Low)'},
    ]

    audio_candidates = [
        f for f in raw_formats
        if f.get('vcodec') == 'none' and f.get('acodec') not in (None, 'none')
    ]
    best_audio = sorted(audio_candidates, key=score_audio_stream, reverse=True)
    best_audio_stream = best_audio[0] if best_audio else None
    best_m4a_candidates = [
        f for f in best_audio
        if f.get('ext') == 'm4a' or str(f.get('acodec') or '').startswith('mp4a')
    ]
    best_m4a_stream = best_m4a_candidates[0] if best_m4a_candidates else None

    parsed_options = []

    for target in quality_targets:
        matching = []
        for f in raw_formats:
            if f.get('vcodec') == 'none':
                continue
            w, h = parse_dimensions(f)
            # For vertical videos, short edge determines resolution tier (e.g. 1080x1920 -> 1080p)
            quality_edge = min(h, w) if (is_vertical and h > 0 and w > 0) else h
            note = (f.get('format_note') or '').lower()
            res = (f.get('resolution') or '').lower()

            matched = False
            if target['label'] == '8K':
                matched = quality_edge >= 4320 or w >= 7680 or '4320p' in note or '8k' in note or '7680x' in res
            elif target['label'] == '4K':
                matched = (2160 <= quality_edge < 4320) or (3840 <= w < 7680 and not is_vertical) or '2160p' in note or '4k' in note or '3840x' in res
            elif target['label'] == '2K':
                matched = (1440 <= quality_edge < 2160) or (2560 <= w < 3840 and not is_vertical) or '1440p' in note or '2k' in note
            elif target['label'] == '1080p':
                matched = (1080 <= quality_edge < 1440) or (1920 <= w < 2560 and not is_vertical) or '1080p' in note or 'fhd' in note
            elif target['label'] == '720p':
                matched = (720 <= quality_edge < 1080) or (1280 <= w < 1920 and not is_vertical) or '720p' in note
            elif target['label'] == '480p':
                matched = (480 <= quality_edge < 720) or '480p' in note
            elif target['label'] == '360p':
                matched = (360 <= quality_edge < 480) or '360p' in note
            elif target['label'] == '240p':
                matched = 144 <= quality_edge < 360

            if matched:
                matching.append((f, quality_edge))

        if matching:
            matching.sort(
                key=lambda item: score_video_stream(item[0], item[1]),
                reverse=True
            )
            best_match, _ = matching[0]
            bw, bh = parse_dimensions(best_match)

            is_video_only = best_match.get('acodec') == 'none'
            has_audio = not is_video_only
            requires_merge = is_video_only

            raw_format_id = str(best_match.get('format_id') or 'best')
            if requires_merge:
                dim_filter = f"width<={target['dim_cap']}" if is_vertical else f"height<={target['dim_cap']}"
                fps_pref = f"bestvideo[{dim_filter}][fps>=50]+bestaudio/" if (best_match.get('fps') or 0) >= 50 else ""
                best_audio_id = str(best_audio_stream.get('format_id')) if (best_audio_stream and best_audio_stream.get('format_id')) else ''
                audio_pair = f"{raw_format_id}+{best_audio_id}/" if best_audio_id else ""
                format_id = (
                    f"{audio_pair}"
                    f"{raw_format_id}+ba/"
                    f"{fps_pref}"
                    f"bestvideo[{dim_filter}]+bestaudio/"
                    f"best[{dim_filter}]/best"
                )
            else:
                format_id = raw_format_id

            video_size = best_match.get('filesize') or best_match.get('filesize_approx') or 0
            if not video_size and duration > 0 and best_match.get('tbr'):
                video_size = int((best_match['tbr'] * 1024 * duration) / 8)

            audio_size = 0
            if requires_merge and best_audio_stream:
                audio_size = best_audio_stream.get('filesize') or best_audio_stream.get('filesize_approx') or 0
                best_a_br = best_audio_stream.get('abr') or best_audio_stream.get('tbr')
                if not audio_size and duration > 0 and best_a_br:
                    audio_size = int((best_a_br * 1024 * duration) / 8)

            total_size = video_size + audio_size

            parsed_options.append({
                'formatId': format_id,
                'qualityLabel': target['label'],
                'resolution': target['name'],
                'ext': 'mp4',
                'fps': best_match.get('fps'),
                'filesizeApprox': total_size if total_size > 0 else None,
                'filesizeFormatted': format_bytes(total_size) if total_size > 0 else 'Estimated at download',
                'filesize': total_size if total_size > 0 else None,
                'hasAudio': True,
                'requiresMerge': requires_merge,
                'vcodec': best_match.get('vcodec'),
                'acodec': best_match.get('acodec') if has_audio else (best_audio_stream.get('acodec') if best_audio_stream else 'aac'),
                'abr': int(round(best_audio_stream.get('abr') or best_audio_stream.get('tbr'))) if (requires_merge and best_audio_stream and (best_audio_stream.get('abr') or best_audio_stream.get('tbr'))) else None,
                'width': bw or best_match.get('width'),
                'height': bh or best_match.get('height'),
            })

    # Fallback if video streams exist without standard height metadata
    video_candidates = [f for f in raw_formats if f.get('vcodec') != 'none']
    if not parsed_options and video_candidates:
        video_candidates.sort(key=lambda f: score_video_stream(f, 0), reverse=True)
        best_v = video_candidates[0]
        is_video_only = best_v.get('acodec') == 'none'
        has_audio = not is_video_only
        v_size = best_v.get('filesize') or best_v.get('filesize_approx') or 0
        w_val, h_val = parse_dimensions(best_v)
        raw_v_id = str(best_v.get('format_id') or 'b')
        best_audio_id = str(best_audio_stream.get('format_id')) if (best_audio_stream and best_audio_stream.get('format_id')) else ''
        fmt_id = f"{raw_v_id}+{best_audio_id}/{raw_v_id}+ba/best" if (not has_audio and best_audio_id) else raw_v_id
        parsed_options.append({
            'formatId': fmt_id,
            'qualityLabel': 'Best',
            'resolution': f"{w_val}×{h_val}" if (w_val and h_val) else 'Best Available',
            'ext': 'mp4',
            'fps': best_v.get('fps'),
            'filesizeApprox': v_size if v_size > 0 else None,
            'filesizeFormatted': format_bytes(v_size) if v_size > 0 else 'Calculated at download',
            'hasAudio': True,
            'requiresMerge': not has_audio,
            'vcodec': best_v.get('vcodec'),
            'acodec': best_v.get('acodec') if has_audio else (best_audio_stream.get('acodec') if best_audio_stream else 'aac'),
            'width': w_val or best_v.get('width'),
            'height': h_val or best_v.get('height'),
        })

    # Ensure a 4K option is always available when video streams exist (native 4K or FFmpeg Lanczos 4K upscale)
    has_native_4k = any(opt.get('qualityLabel') in ('8K', '4K') for opt in parsed_options)
    best_native_video = next((opt for opt in parsed_options if opt.get('qualityLabel') != 'Audio Only'), None)
    if not has_native_4k and best_native_video:
        upscale_opt = {
            'formatId': best_native_video['formatId'],
            'qualityLabel': '4K',
            'resolution': '2160p (4K UHD · Enhanced)',
            'ext': 'mp4',
            'fps': best_native_video.get('fps'),
            'filesizeApprox': None,
            'filesizeFormatted': 'Upscaled via FFmpeg',
            'filesize': None,
            'hasAudio': True,
            'requiresMerge': True,
            'isUpscaled': True,
            'vcodec': best_native_video.get('vcodec'),
            'acodec': best_native_video.get('acodec'),
            'abr': best_native_video.get('abr'),
            'width': 2160 if is_vertical else 3840,
            'height': 3840 if is_vertical else 2160,
        }
        parsed_options.insert(0, upscale_opt)

    # High-bitrate Audio Options: 320 kbps MP3 + Native/M4A Best Audio
    if best_audio_stream:
        best_a_id = str(best_audio_stream.get('format_id') or 'ba/b')
        best_a_br = best_audio_stream.get('abr') or best_audio_stream.get('tbr')
        a_size = best_audio_stream.get('filesize') or best_audio_stream.get('filesize_approx') or 0
        if not a_size and duration > 0 and best_a_br:
            a_size = int((best_a_br * 1024 * duration) / 8)

        mp3_est_size = int((320 * 1024 * duration) / 8) if duration > 0 else a_size
        parsed_options.append({
            'formatId': f"{best_a_id}/ba/b" if best_a_id != 'ba/b' else 'ba/b',
            'qualityLabel': 'Audio Only',
            'resolution': '320 kbps MP3 (HQ)' if not best_a_br else f"320 kbps MP3 (from {int(round(best_a_br))}k source)",
            'ext': 'mp3',
            'audioVariant': 'mp3',
            'filesizeApprox': mp3_est_size if mp3_est_size > 0 else None,
            'filesizeFormatted': format_bytes(mp3_est_size) if mp3_est_size > 0 else 'Estimated at download',
            'filesize': mp3_est_size if mp3_est_size > 0 else None,
            'hasAudio': True,
            'requiresMerge': False,
            'acodec': 'mp3',
            'abr': 320,
        })

        m4a_src = best_m4a_stream or best_audio_stream
        m4a_id = str(m4a_src.get('format_id') or 'ba[ext=m4a]/ba/b')
        m4a_br = m4a_src.get('abr') or m4a_src.get('tbr')
        m4a_size = m4a_src.get('filesize') or m4a_src.get('filesize_approx') or 0
        if not m4a_size and duration > 0 and m4a_br:
            m4a_size = int((m4a_br * 1024 * duration) / 8)

        parsed_options.append({
            'formatId': f"{m4a_id}/ba[ext=m4a]/ba/b",
            'qualityLabel': 'Audio Only',
            'resolution': f"{int(round(m4a_br))} kbps AAC M4A (Native)" if m4a_br else 'Original AAC M4A',
            'ext': 'm4a',
            'audioVariant': 'm4a',
            'filesizeApprox': m4a_size if m4a_size > 0 else None,
            'filesizeFormatted': format_bytes(m4a_size) if m4a_size > 0 else 'Estimated at download',
            'filesize': m4a_size if m4a_size > 0 else None,
            'hasAudio': True,
            'requiresMerge': False,
            'acodec': m4a_src.get('acodec') or 'aac',
            'abr': int(round(m4a_br)) if m4a_br else None,
        })

    return {
        'id': str(raw.get('id', '')),
        'title': raw.get('title') or 'Untitled Video',
        'description': raw.get('description'),
        'thumbnail': raw.get('thumbnail'),
        'duration': duration,
        'durationFormatted': format_duration(duration),
        'uploader': raw.get('uploader') or 'Unknown Author',
        'uploaderUrl': raw.get('uploader_url'),
        'viewCount': raw.get('view_count'),
        'originalUrl': video_url,
        'isVertical': is_vertical,
        'aspectRatio': aspect_ratio,
        'license': raw.get('license'),
        'formats': parsed_options,
    }


def _run_yt_dlp_extract(video_url, format_selector=None):
    if yt_dlp is None:
        raise RuntimeError("yt-dlp is not installed in the Python environment.")

    cookie_file = get_cookie_file()
    has_node = shutil.which('node') is not None

    # Always try yt-dlp's default multi-client chain first (exposes 4K/2K/1080p even without Node)
    if has_node:
        client_strategies = [
            None,
            ['android_vr', 'tv_downgraded'],
            ['web_embedded', 'android', 'ios'],
        ]
    else:
        client_strategies = [
            None,
            ['android_vr', 'tv_downgraded'],
            ['android', 'ios'],
        ]

    raw = None
    last_err_str = ''

    try:
        for clients in client_strategies:
            ydl_opts = {
                'quiet': True,
                'no_warnings': True,
                'skip_download': True,
                'extract_flat': False,
                'no_color': True,
                'noplaylist': True,
                'cachedir': False,
                'socket_timeout': 15,
                'ignore_no_formats_error': True if not format_selector else False,
            }

            if format_selector:
                ydl_opts['format'] = format_selector

            if has_node:
                ydl_opts['js_runtimes'] = {'node': {'path': None}}
                ydl_opts['remote_components'] = ['ejs:github']

            if clients:
                ydl_opts['extractor_args'] = {
                    'youtube': {
                        'player_client': clients,
                    }
                }

            if cookie_file and os.path.exists(cookie_file):
                ydl_opts['cookiefile'] = cookie_file

            try:
                with yt_dlp.YoutubeDL(ydl_opts) as ydl:
                    raw = ydl.extract_info(video_url, download=False)
                if format_selector:
                    if raw and (raw.get('url') or raw.get('requested_formats') or has_playable_formats(raw)):
                        break
                elif has_playable_formats(raw):
                    break
            except Exception as err:
                last_err_str = str(err)
                if any(k in last_err_str for k in ['DRM', 'Private video', 'Video unavailable', '404']):
                    break
                continue
    finally:
        if cookie_file and cookie_file.startswith(tempfile.gettempdir()):
            try:
                os.unlink(cookie_file)
            except Exception:
                pass

    if not raw:
        if 'DRM' in last_err_str:
            raise RuntimeError("This content is protected by DRM and cannot be downloaded.")
        elif 'Private video' in last_err_str:
            raise RuntimeError("This video is private and cannot be downloaded.")
        elif 'Video unavailable' in last_err_str or '404' in last_err_str:
            raise RuntimeError("The requested video was not found or is unavailable.")
        elif 'Sign in' in last_err_str or 'bot' in last_err_str:
            raise RuntimeError(
                "YouTube has restricted automated access on this cloud server IP. "
                "This is an access-control restriction by YouTube against datacenter IP ranges. "
                "Supported alternatives (such as Archive.org, Vimeo, SoundCloud, or direct media streams) "
                "can be analyzed and downloaded directly, or you can configure YT_COOKIES on your backend."
            )
        else:
            clean_err = re.sub(r'^ERROR:\s*', '', last_err_str.strip())
            raise RuntimeError(clean_err if clean_err else "Failed to retrieve media information from source.")

    return raw


def extract_video_info(video_url):
    raw = _run_yt_dlp_extract(video_url)
    return map_raw_to_metadata(raw, video_url)


def resolve_stream_info(video_url, format_id):
    if not format_id or not isinstance(format_id, str):
        raise RuntimeError("A valid format ID is required.")

    raw = _run_yt_dlp_extract(video_url, format_selector=format_id)

    requested_formats = raw.get('requested_formats')
    if isinstance(requested_formats, list) and len(requested_formats) > 1:
        raise RuntimeError(
            "This resolution combines separate video and audio tracks via FFmpeg muxing. "
            "Configure MEDIAVAULT_BACKEND_URL for 1080p/4K muxing, or select a Native single-stream MP4 / M4A option."
        )

    chosen = requested_formats[0] if (isinstance(requested_formats, list) and len(requested_formats) == 1) else raw
    stream_url = chosen.get('url')
    if not stream_url or not isinstance(stream_url, str) or not stream_url.startswith(('http://', 'https://')):
        raise RuntimeError("No direct downloadable media stream was exposed for the selected format.")

    protocol = (chosen.get('protocol') or '').lower()
    lower_url = stream_url.lower()
    if any(p in protocol for p in ['m3u8', 'dash', 'ism']) or '.m3u8' in lower_url or '.mpd' in lower_url:
        raise RuntimeError(
            "This format uses segmented manifest streaming (HLS/DASH) and requires FFmpeg on MEDIAVAULT_BACKEND_URL."
        )

    ext = (chosen.get('ext') or 'mp4').lower().lstrip('.')
    if ext not in ('mp4', 'webm', 'mkv', 'm4a', 'mp3', 'opus', 'aac', 'mov', 'ogg'):
        ext = 'mp4'

    raw_headers = chosen.get('http_headers') or raw.get('http_headers') or {}
    safe_headers = {}
    if isinstance(raw_headers, dict):
        for k, v in raw_headers.items():
            if isinstance(k, str) and isinstance(v, str) and k.lower() in (
                'user-agent', 'referer', 'origin', 'accept', 'accept-language'
            ):
                safe_headers[k] = v

    filesize = chosen.get('filesize') or chosen.get('filesize_approx')
    return {
        'streamUrl': stream_url,
        'ext': ext,
        'httpHeaders': safe_headers,
        'filesize': filesize if isinstance(filesize, (int, float)) else None,
        'title': raw.get('title') or 'Untitled Video',
    }


class handler(BaseHTTPRequestHandler):
    """
    Vercel Serverless Function HTTP Handler
    """

    def _send_json(self, status_code, data):
        body = json.dumps(data, ensure_ascii=False).encode('utf-8')
        self.send_response(status_code)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type, x-vercel-protection-bypass, authorization')
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type, x-vercel-protection-bypass, authorization')
        self.end_headers()

    def do_GET(self):
        cookie_file = get_cookie_file()
        if cookie_file and cookie_file.startswith(tempfile.gettempdir()):
            try:
                os.unlink(cookie_file)
            except Exception:
                pass
        self._send_json(200, {
            'success': True,
            'service': 'MediaVault Python Extraction Engine',
            'status': 'healthy',
            'python_version': sys.version.split()[0],
            'yt_dlp_ready': yt_dlp is not None,
            'yt_dlp_version': getattr(getattr(yt_dlp, 'version', None), '__version__', None) if yt_dlp else None,
            'cookies_configured': cookie_file is not None,
        })

    def do_POST(self):
        try:
            content_length = int(self.headers.get('Content-Length', 0))
            if content_length <= 0:
                self._send_json(400, {'success': False, 'error': 'Empty request body.'})
                return

            body_bytes = self.rfile.read(content_length)
            payload = json.loads(body_bytes.decode('utf-8'))
            action = str(payload.get('action') or 'extract').strip().lower()
            url = str(payload.get('url') or '').strip()

            if not url:
                self._send_json(400, {'success': False, 'error': 'A video URL is required.'})
                return

            if action == 'resolve':
                format_id = str(payload.get('formatId') or '').strip()
                if not format_id:
                    self._send_json(400, {'success': False, 'error': 'A formatId is required for resolve.'})
                    return
                resolved = resolve_stream_info(url, format_id)
                self._send_json(200, {'success': True, 'data': resolved})
                return

            metadata = extract_video_info(url)
            self._send_json(200, {'success': True, 'data': metadata})

        except json.JSONDecodeError:
            self._send_json(400, {'success': False, 'error': 'Invalid JSON in request.'})
        except Exception as e:
            self._send_json(422, {'success': False, 'error': str(e)})


if __name__ == '__main__':
    if len(sys.argv) < 2:
        sys.stderr.write("Usage: python api/extract.py <video_url> [--resolve <format_id>]\n")
        sys.exit(1)

    target_url = sys.argv[1].strip()
    try:
        if len(sys.argv) >= 4 and sys.argv[2] == '--resolve':
            result = resolve_stream_info(target_url, sys.argv[3].strip())
        else:
            result = extract_video_info(target_url)
        sys.stdout.buffer.write(json.dumps(result, ensure_ascii=False).encode('utf-8'))
        sys.exit(0)
    except Exception as exc:
        sys.stderr.write(str(exc) + "\n")
        sys.exit(1)
