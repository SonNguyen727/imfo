import os
import re
import sys
import urllib.parse
from flask import Flask, jsonify, request, send_file, render_template_string
from mutagen.mp3 import MP3
import webbrowser
import threading

app = Flask(__name__)

# Search paths for default osu! directory
def get_default_osu_path():
    home = os.path.expanduser('~')
    common_paths = [
        os.path.join(home, '.local/share/osu-wine/Drive_C/osu/Songs'),
        os.path.join(home, '.var/app/sh.ppy.osu/data/osu/Songs'),
        os.path.join(home, '.wine/drive_c/osu/Songs'),
        os.path.join(home, '.wine/drive_c/Program Files (x86)/osu!/Songs'),
        os.path.join(home, 'Games/osu/drive_c/osu/Songs'),
        os.path.join(home, 'osu/Songs'),
        os.path.join(home, 'osu-stable/Songs'),
    ]
    for p in common_paths:
        if os.path.isdir(p):
            return p
    return ''

def find_file_case_insensitive(directory, filename):
    filename_lower = filename.lower()
    try:
        for f in os.listdir(directory):
            if f.lower() == filename_lower:
                return f
    except Exception:
        pass
    return None

def find_largest_image(directory):
    image_extensions = ('.jpg', '.jpeg', '.png', '.webp')
    largest_file = None
    largest_size = -1
    try:
        for f in os.listdir(directory):
            if f.lower().endswith(image_extensions):
                p = os.path.join(directory, f)
                try:
                    size = os.path.getsize(p)
                    if size > largest_size:
                        largest_size = size
                        largest_file = f
                except Exception:
                    pass
    except Exception:
        pass
    return os.path.join(directory, largest_file) if largest_file else None

def parse_folder_name(folder_name):
    # Osu folders are typically: "123456 Artist - Title" or "Artist - Title"
    match = re.match(r'^(\d+)\s+(.*)$', folder_name)
    if match:
        content = match.group(2)
    else:
        content = folder_name
        
    if ' - ' in content:
        parts = content.split(' - ', 1)
        artist = parts[0].strip()
        title = parts[1].strip()
    else:
        artist = 'Unknown Artist'
        title = content.strip()
        
    return artist, title

def parse_osu_file(osu_path, folder_path):
    metadata = {
        'title': 'Unknown Title',
        'artist': 'Unknown Artist',
        'creator': 'Unknown Creator',
        'audio_path': None,
        'bg_path': None,
        'folder': os.path.basename(folder_path)
    }
    
    try:
        with open(osu_path, 'r', encoding='utf-8', errors='ignore') as f:
            content = f.read()
            
        current_section = None
        audio_filename = None
        bg_filename = None
        
        for line in content.splitlines():
            line = line.strip()
            if not line:
                continue
            if line.startswith('[') and line.endswith(']'):
                current_section = line[1:-1]
                continue
                
            if current_section == 'General':
                if line.startswith('AudioFilename:'):
                    audio_filename = line.split(':', 1)[1].strip()
            elif current_section == 'Metadata':
                if line.startswith('TitleUnicode:'):
                    val = line.split(':', 1)[1].strip()
                    if val:
                        metadata['title'] = val
                elif line.startswith('Title:') and metadata['title'] == 'Unknown Title':
                    metadata['title'] = line.split(':', 1)[1].strip()
                    
                if line.startswith('ArtistUnicode:'):
                    val = line.split(':', 1)[1].strip()
                    if val:
                        metadata['artist'] = val
                elif line.startswith('Artist:') and metadata['artist'] == 'Unknown Artist':
                    metadata['artist'] = line.split(':', 1)[1].strip()
                    
                if line.startswith('Creator:'):
                    metadata['creator'] = line.split(':', 1)[1].strip()
                    
            elif current_section == 'Events':
                # Background event: 0,0,"bg.jpg",0,0
                parts = [p.strip() for p in line.split(',')]
                if len(parts) >= 3 and parts[0] == '0':
                    bg = parts[2]
                    if bg.startswith('"') and bg.endswith('"'):
                        bg = bg[1:-1]
                    bg_filename = bg
                    
        if audio_filename:
            audio_filename_clean = os.path.basename(audio_filename)
            matched_audio = find_file_case_insensitive(folder_path, audio_filename_clean)
            if matched_audio:
                metadata['audio_path'] = os.path.join(folder_path, matched_audio)
                
        if bg_filename:
            bg_filename_clean = os.path.basename(bg_filename)
            matched_bg = find_file_case_insensitive(folder_path, bg_filename_clean)
            if matched_bg:
                metadata['bg_path'] = os.path.join(folder_path, matched_bg)
            else:
                metadata['bg_path'] = find_largest_image(folder_path)
        else:
            metadata['bg_path'] = find_largest_image(folder_path)
            
    except Exception as e:
        print(f"Error parsing .osu file {osu_path}: {e}")
        
    return metadata

def scan_songs_directory(songs_dir):
    songs_list = []
    
    if not os.path.isdir(songs_dir):
        return []
        
    # Iterate through each folder
    try:
        folders = sorted(os.listdir(songs_dir))
    except Exception as e:
        print(f"Error listing songs directory: {e}")
        return []
        
    for index, folder_name in enumerate(folders):
        folder_path = os.path.join(songs_dir, folder_name)
        if not os.path.isdir(folder_path):
            continue
            
        # 1. Parse .osu files first
        try:
            osu_files = [f for f in os.listdir(folder_path) if f.lower().endswith('.osu')]
        except Exception:
            continue
            
        song_data = None
        if osu_files:
            # Parse the first .osu file alphabetically to be consistent
            osu_files.sort()
            osu_path = os.path.join(folder_path, osu_files[0])
            song_data = parse_osu_file(osu_path, folder_path)
            
        # 2. Fallback if no .osu file or if the audio file it references doesn't exist
        if not song_data or not song_data['audio_path'] or not os.path.exists(song_data['audio_path']):
            try:
                mp3_files = [f for f in os.listdir(folder_path) if f.lower().endswith('.mp3')]
            except Exception:
                continue
                
            if not mp3_files:
                continue
                
            # Check for audio.mp3
            audio_mp3_name = None
            for f in mp3_files:
                if f.lower() == 'audio.mp3':
                    audio_mp3_name = f
                    break
                    
            if audio_mp3_name:
                selected_mp3 = audio_mp3_name
            else:
                # Find the longest duration mp3 file
                longest_duration = -1
                selected_mp3 = None
                for f in mp3_files:
                    p = os.path.join(folder_path, f)
                    try:
                        length = MP3(p).info.length
                        if length > longest_duration:
                            longest_duration = length
                            selected_mp3 = f
                    except Exception:
                        # Fallback to file size if mutagen fails
                        try:
                            size = os.path.getsize(p)
                            if size > longest_duration:
                                longest_duration = size
                                selected_mp3 = f
                        except Exception:
                            pass
                            
            if not selected_mp3:
                continue
                
            audio_path = os.path.join(folder_path, selected_mp3)
            artist, title = parse_folder_name(folder_name)
            bg_path = find_largest_image(folder_path)
            
            song_data = {
                'title': title,
                'artist': artist,
                'creator': 'Unknown Creator',
                'audio_path': audio_path,
                'bg_path': bg_path,
                'folder': folder_name
            }
            
        # Generate an ID for easy playlist lookup
        song_data['id'] = index
        songs_list.append(song_data)
        
    return songs_list

# API Routes
@app.route('/')
def index():
    # We will serve the index.html directly from a file
    try:
        with open('templates/index.html', 'r', encoding='utf-8') as f:
            return render_template_string(f.read())
    except FileNotFoundError:
        return "Frontend files not created yet. Please wait.", 404

@app.route('/api/default-path')
def default_path():
    return jsonify({'path': get_default_osu_path()})

@app.route('/api/scan')
def scan():
    path = request.args.get('path', '')
    if not path:
        return jsonify({'error': 'No path provided'}), 400
    
    path = os.path.expanduser(path)
    if not os.path.isdir(path):
        return jsonify({'error': f'Directory does not exist: {path}'}), 400
        
    songs = scan_songs_directory(path)
    return jsonify({'songs': songs, 'count': len(songs)})

@app.route('/api/audio')
def get_audio():
    file_path = request.args.get('path', '')
    if not file_path or not os.path.isfile(file_path):
        return "Audio file not found", 404
    # send_file with conditional=True supports HTTP Range requests for seeking
    return send_file(file_path, mimetype='audio/mpeg', conditional=True)

@app.route('/api/bg')
def get_bg():
    file_path = request.args.get('path', '')
    if not file_path or not os.path.isfile(file_path):
        return "Background image not found", 404
    # Guess mime type based on extension
    mime = 'image/jpeg'
    if file_path.lower().endswith('.png'):
        mime = 'image/png'
    elif file_path.lower().endswith('.webp'):
        mime = 'image/webp'
    return send_file(file_path, mimetype=mime)

def open_browser():
    # Give the Flask server a second to start up
    webbrowser.open('http://127.0.0.1:8000')

if __name__ == '__main__':
    # Start browser auto-opener thread
    threading.Timer(1.0, open_browser).start()
    # Run the Flask app on localhost, port 8000
    app.run(host='127.0.0.1', port=8000, debug=False)
