// App State
let songs = [];
let filteredSongs = [];
let currentIndex = -1;
let isPlaying = false;
let isShuffle = false;
let isRepeat = 'none'; // 'none' | 'one' | 'all'
let lastVolume = 0.7;

// DOM Elements
const audio = document.getElementById('audio-element');
const pathInput = document.getElementById('songs-path-input');
const scanBtn = document.getElementById('scan-btn');
const scanStatus = document.getElementById('scan-status');
const searchInput = document.getElementById('search-input');
const sortSelect = document.getElementById('sort-select');
const trackList = document.getElementById('track-list');
const ambientBg = document.getElementById('ambient-bg');
const sidebarToggle = document.getElementById('sidebar-toggle');
const sidebar = document.querySelector('.sidebar');

// Player Detail Elements
const playerAlbumArt = document.getElementById('player-album-art');
const playerTitle = document.getElementById('player-title');
const playerArtist = document.getElementById('player-artist');
const playerCreator = document.getElementById('player-creator');
const playBtn = document.getElementById('play-btn');
const playIcon = document.getElementById('play-icon');
const prevBtn = document.getElementById('prev-btn');
const nextBtn = document.getElementById('next-btn');
const shuffleBtn = document.getElementById('shuffle-btn');
const repeatBtn = document.getElementById('repeat-btn');
const muteBtn = document.getElementById('mute-btn');
const volumeIcon = document.getElementById('volume-icon');
const volumeSlider = document.getElementById('volume-slider');

// Progress Bar Elements
const currentTimeEl = document.getElementById('current-time');
const totalTimeEl = document.getElementById('total-time');
const progressBarBg = document.getElementById('progress-bar-bg');
const progressBarFill = document.getElementById('progress-bar-fill');
const progressHandle = document.getElementById('progress-handle');
const wrapper = document.querySelector('.visualizer-wrapper');

// Web Audio API Elements for Visualizer
let audioCtx = null;
let analyser = null;
let source = null;
let animationId = null;

// Initialize Lucide Icons
lucide.createIcons();

// Retrieve detected default path on load
window.addEventListener('DOMContentLoaded', async () => {
    try {
        const response = await fetch('/api/default-path');
        const data = await response.json();
        if (data.path) {
            pathInput.value = data.path;
        }
    } catch (e) {
        console.error('Error fetching default path', e);
    }
});

// Event Listeners
scanBtn.addEventListener('click', scanSongs);
sidebarToggle.addEventListener('click', toggleSidebar);
sidebar.addEventListener('transitionend', () => {
    resizeCanvas();
});
pathInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') scanSongs();
});

searchInput.addEventListener('input', applyFiltersAndSort);
sortSelect.addEventListener('change', applyFiltersAndSort);

// Media player events
playBtn.addEventListener('click', togglePlay);
prevBtn.addEventListener('click', playPrevious);
nextBtn.addEventListener('click', playNext);
shuffleBtn.addEventListener('click', toggleShuffle);
repeatBtn.addEventListener('click', toggleRepeat);
muteBtn.addEventListener('click', toggleMute);
volumeSlider.addEventListener('input', handleVolumeChange);

// Seek Bar Interaction
progressBarBg.parentElement.addEventListener('mousedown', startSeeking);

// Audio tag hooks
audio.addEventListener('timeupdate', updateProgressBar);
audio.addEventListener('durationchange', updateDuration);
audio.addEventListener('ended', handlePlaybackEnd);

// Keyboard Shortcuts
document.addEventListener('keydown', handleKeyboardShortcuts);

// Sidebar Toggle Function
function toggleSidebar() {
    sidebar.classList.toggle('collapsed');
    // Call resize immediately so it updates responsiveness during transition
    resizeCanvas();
}

// 1. Scan Songs Function
async function scanSongs() {
    const path = pathInput.value.trim();
    if (!path) {
        showStatus('Please enter a folder path.', 'error');
        return;
    }

    scanStatus.textContent = 'Scanning songs...';
    scanStatus.className = 'scan-status loading';
    scanBtn.disabled = true;

    try {
        const response = await fetch(`/api/scan?path=${encodeURIComponent(path)}`);
        const data = await response.json();

        if (data.error) {
            showStatus(data.error, 'error');
            return;
        }

        songs = data.songs || [];
        showStatus(`Successfully loaded ${songs.length} songs!`, 'success');
        
        applyFiltersAndSort();
        
        if (songs.length > 0 && currentIndex === -1) {
            loadSong(0, false);
        }
    } catch (e) {
        showStatus('Failed to scan songs directory.', 'error');
        console.error(e);
    } finally {
        scanBtn.disabled = false;
    }
}

function showStatus(text, type) {
    scanStatus.textContent = text;
    scanStatus.className = `scan-status ${type}`;
    if (type === 'error') {
        scanStatus.style.color = '#ff6666';
    } else if (type === 'success') {
        scanStatus.style.color = '#66ffaa';
    } else {
        scanStatus.style.color = 'var(--text-muted)';
    }
}

// 2. Playlist Filter & Sort
function applyFiltersAndSort() {
    const query = searchInput.value.toLowerCase().trim();
    const sortBy = sortSelect.value;

    // Filter
    filteredSongs = songs.filter(song => {
        return song.title.toLowerCase().includes(query) ||
               song.artist.toLowerCase().includes(query) ||
               song.creator.toLowerCase().includes(query) ||
               song.folder.toLowerCase().includes(query);
    });

    // Sort
    if (sortBy === 'title') {
        filteredSongs.sort((a, b) => a.title.localeCompare(b.title));
    } else if (sortBy === 'artist') {
        filteredSongs.sort((a, b) => a.artist.localeCompare(b.artist));
    } else if (sortBy === 'folder') {
        filteredSongs.sort((a, b) => a.folder.localeCompare(b.folder));
    } else {
        // Default sort (original order from scan)
        filteredSongs.sort((a, b) => a.id - b.id);
    }

    renderPlaylist();
}

function renderPlaylist() {
    if (filteredSongs.length === 0) {
        trackList.innerHTML = `
            <div class="empty-state">
                <i data-lucide="music-4"></i>
                <p>No matching tracks found.</p>
            </div>
        `;
        lucide.createIcons();
        return;
    }

    trackList.innerHTML = '';
    filteredSongs.forEach((song, index) => {
        const item = document.createElement('div');
        item.className = 'track-item';
        
        // Find if this is currently playing
        const isCurrent = currentIndex !== -1 && songs[currentIndex] && songs[currentIndex].id === song.id;
        if (isCurrent) {
            item.classList.add('active');
        }

        const bgUrl = song.bg_path ? `/api/bg?path=${encodeURIComponent(song.bg_path)}` : '/static/default_art.png';

        item.innerHTML = `
            <img class="track-art-mini" src="${bgUrl}" alt="art" onerror="this.src='/static/default_art.png'">
            <div class="track-info-mini">
                <div class="track-title">${escapeHTML(song.title)}</div>
                <div class="track-artist">${escapeHTML(song.artist)}</div>
            </div>
        `;

        item.addEventListener('click', () => {
            initAudioContext();
            // Find index of this song in the original songs array
            const origIndex = songs.findIndex(s => s.id === song.id);
            if (origIndex !== -1) {
                loadSong(origIndex, true);
            }
        });

        trackList.appendChild(item);
    });
}

function escapeHTML(str) {
    return str.replace(/[&<>'"]/g, 
        tag => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[tag] || tag)
    );
}

// 3. Playback Controller
function loadSong(index, shouldPlay = true) {
    if (index < 0 || index >= songs.length) return;
    
    currentIndex = index;
    const song = songs[currentIndex];
    
    // Update Details
    playerTitle.textContent = song.title;
    playerArtist.textContent = song.artist;
    playerCreator.textContent = song.creator !== 'Unknown Creator' ? `Mapped by ${song.creator}` : '';
    
    // Artwork
    const bgUrl = song.bg_path ? `/api/bg?path=${encodeURIComponent(song.bg_path)}` : '/static/default_art.png';
    playerAlbumArt.src = bgUrl;
    playerAlbumArt.onerror = () => { playerAlbumArt.src = '/static/default_art.png'; };
    
    // Ambient BG Blur update
    ambientBg.style.backgroundImage = `url('${bgUrl}')`;
    
    // Source Audio
    audio.src = `/api/audio?path=${encodeURIComponent(song.audio_path)}`;
    
    // Reset seekbar
    progressBarFill.style.width = '0%';
    progressHandle.style.left = '0%';
    currentTimeEl.textContent = '0:00';
    totalTimeEl.textContent = '0:00';

    // Highlight playing track in sidebar
    const items = trackList.querySelectorAll('.track-item');
    items.forEach((item, idx) => {
        const songAtItem = filteredSongs[idx];
        if (songAtItem && songAtItem.id === song.id) {
            item.classList.add('active');
            item.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        } else {
            item.classList.remove('active');
        }
    });

    if (shouldPlay) {
        play();
    } else {
        pause();
    }
}

function play() {
    initAudioContext();
    if (audioCtx && audioCtx.state === 'suspended') {
        audioCtx.resume();
    }
    audio.play().then(() => {
        isPlaying = true;
        document.querySelector('.brand-logo .rotating-logo').style.animationPlayState = 'running';
        wrapper.classList.remove('paused');
        wrapper.classList.add('playing');
        playIcon.setAttribute('data-lucide', 'pause');
        lucide.createIcons();
        startVisualizer();
    }).catch(e => {
        console.error('Playback block', e);
        pause();
    });
}

function pause() {
    audio.pause();
    isPlaying = false;
    document.querySelector('.brand-logo .rotating-logo').style.animationPlayState = 'paused';
    wrapper.classList.remove('playing');
    wrapper.classList.add('paused');
    playIcon.setAttribute('data-lucide', 'play');
    lucide.createIcons();
}

function togglePlay() {
    if (isPlaying) {
        pause();
    } else {
        play();
    }
}

function playNext() {
    if (songs.length === 0) return;
    
    if (isShuffle) {
        const randomIndex = Math.floor(Math.random() * songs.length);
        loadSong(randomIndex, true);
    } else {
        let nextIndex = currentIndex + 1;
        if (nextIndex >= songs.length) {
            nextIndex = 0; // Loop back
        }
        loadSong(nextIndex, true);
    }
}

function playPrevious() {
    if (songs.length === 0) return;
    
    let prevIndex = currentIndex - 1;
    if (prevIndex < 0) {
        prevIndex = songs.length - 1; // Go to end
    }
    loadSong(prevIndex, true);
}

function toggleShuffle() {
    isShuffle = !isShuffle;
    shuffleBtn.classList.toggle('active', isShuffle);
}

function toggleRepeat() {
    if (isRepeat === 'none') {
        isRepeat = 'all';
        repeatBtn.classList.add('active');
        repeatBtn.querySelector('i').setAttribute('data-lucide', 'repeat');
    } else if (isRepeat === 'all') {
        isRepeat = 'one';
        repeatBtn.classList.add('active');
        repeatBtn.querySelector('i').setAttribute('data-lucide', 'repeat-1');
    } else {
        isRepeat = 'none';
        repeatBtn.classList.remove('active');
        repeatBtn.querySelector('i').setAttribute('data-lucide', 'repeat');
    }
    lucide.createIcons();
}

function handlePlaybackEnd() {
    if (isRepeat === 'one') {
        audio.currentTime = 0;
        play();
    } else {
        playNext();
    }
}

// 4. Volume Controls
function handleVolumeChange(e) {
    const vol = parseFloat(e.target.value);
    audio.volume = vol;
    lastVolume = vol;
    updateVolumeIcon(vol);
}

function toggleMute() {
    if (audio.volume > 0) {
        lastVolume = audio.volume;
        audio.volume = 0;
        volumeSlider.value = 0;
        updateVolumeIcon(0);
    } else {
        audio.volume = lastVolume;
        volumeSlider.value = lastVolume;
        updateVolumeIcon(lastVolume);
    }
}

function updateVolumeIcon(vol) {
    if (vol === 0) {
        volumeIcon.setAttribute('data-lucide', 'volume-x');
    } else if (vol < 0.3) {
        volumeIcon.setAttribute('data-lucide', 'volume');
    } else if (vol < 0.7) {
        volumeIcon.setAttribute('data-lucide', 'volume-1');
    } else {
        volumeIcon.setAttribute('data-lucide', 'volume-2');
    }
    lucide.createIcons();
}

// 5. Seek Bar interaction
function updateProgressBar() {
    if (audio.duration) {
        const pct = (audio.currentTime / audio.duration) * 100;
        progressBarFill.style.width = `${pct}%`;
        progressHandle.style.left = `${pct}%`;
        currentTimeEl.textContent = formatTime(audio.currentTime);
    }
}

function updateDuration() {
    if (audio.duration) {
        totalTimeEl.textContent = formatTime(audio.duration);
    }
}

function formatTime(secs) {
    const m = Math.floor(secs / 60);
    const s = Math.floor(secs % 60).toString().padStart(2, '0');
    return `${m}:${s}`;
}

function startSeeking(e) {
    // Prevent default selection text behavior
    e.preventDefault();
    seek(e);
    
    document.addEventListener('mousemove', seek);
    document.addEventListener('mouseup', stopSeeking);
}

function seek(e) {
    const rect = progressBarBg.getBoundingClientRect();
    let pct = (e.clientX - rect.left) / rect.width;
    pct = Math.max(0, Math.min(1, pct)); // clamp 0-1
    
    progressBarFill.style.width = `${pct * 100}%`;
    progressHandle.style.left = `${pct * 100}%`;
    
    if (audio.duration) {
        audio.currentTime = pct * audio.duration;
        currentTimeEl.textContent = formatTime(audio.currentTime);
    }
}

function stopSeeking() {
    document.removeEventListener('mousemove', seek);
    document.removeEventListener('mouseup', stopSeeking);
}

// 6. Keyboard Shortcuts
function handleKeyboardShortcuts(e) {
    // Ignore keyboard shortcuts if focus is in text input elements
    if (document.activeElement.tagName === 'INPUT') return;

    switch (e.code) {
        case 'Space':
            e.preventDefault();
            togglePlay();
            break;
        case 'ArrowLeft':
            e.preventDefault();
            audio.currentTime = Math.max(0, audio.currentTime - 5);
            updateProgressBar();
            break;
        case 'ArrowRight':
            e.preventDefault();
            audio.currentTime = Math.min(audio.duration || 0, audio.currentTime + 5);
            updateProgressBar();
            break;
        case 'ArrowUp':
            e.preventDefault();
            audio.volume = Math.min(1, audio.volume + 0.05);
            volumeSlider.value = audio.volume;
            updateVolumeIcon(audio.volume);
            break;
        case 'ArrowDown':
            e.preventDefault();
            audio.volume = Math.max(0, audio.volume - 0.05);
            volumeSlider.value = audio.volume;
            updateVolumeIcon(audio.volume);
            break;
        case 'KeyS':
            toggleShuffle();
            break;
        case 'KeyR':
            toggleRepeat();
            break;
        case 'KeyM':
            toggleMute();
            break;
        case 'KeyH':
            toggleSidebar();
            break;
    }
}

// 7. Visualizer Renderer
const canvas = document.getElementById('visualizer-canvas');
const ctx = canvas.getContext('2d');

function resizeCanvas() {
    canvas.width = canvas.parentElement.clientWidth;
    canvas.height = canvas.parentElement.clientHeight;
}
window.addEventListener('resize', resizeCanvas);
resizeCanvas();

function initAudioContext() {
    if (audioCtx) return;
    
    try {
        audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        analyser = audioCtx.createAnalyser();
        analyser.fftSize = 256; // 128 frequencies bins
        
        source = audioCtx.createMediaElementSource(audio);
        source.connect(analyser);
        analyser.connect(audioCtx.destination);
    } catch (err) {
        console.error('Failed to create AudioContext:', err);
    }
}

function startVisualizer() {
    if (animationId) return;
    renderVisualizer();
}

function renderVisualizer() {
    animationId = requestAnimationFrame(renderVisualizer);
    
    if (!analyser) return;
    
    const bufferLength = analyser.frequencyBinCount;
    const dataArray = new Uint8Array(bufferLength);
    analyser.getByteFrequencyData(dataArray);
    
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    
    const centerX = canvas.width / 2;
    const centerY = canvas.height / 2;
    const innerRadius = 127; // Circle boundary (visual ring is ~250px wide -> radius = 125px)
    
    const barCount = 100;
    const angleStep = (Math.PI * 2) / barCount;
    
    for (let i = 0; i < barCount; i++) {
        // Focus on lower-mid frequencies (mostly index 0-80) where beats reside
        const dataIndex = Math.floor((i / barCount) * (bufferLength * 0.75));
        const val = dataArray[dataIndex] || 0;
        
        // Scale height: maximum extension is 45px
        const barHeight = (val / 255) * 45;
        
        const angle = i * angleStep;
        
        // Starting coords on circular boundary
        const x1 = centerX + Math.cos(angle) * innerRadius;
        const y1 = centerY + Math.sin(angle) * innerRadius;
        
        // Ending coords extending outwards
        const x2 = centerX + Math.cos(angle) * (innerRadius + barHeight);
        const y2 = centerY + Math.sin(angle) * (innerRadius + barHeight);
        
        // Color transition around the circle (from pink to cyan-blue)
        const hue = (i / barCount) * 360;
        ctx.strokeStyle = `hsla(${hue}, 100%, 72%, 0.85)`;
        ctx.lineWidth = 2.5;
        ctx.lineCap = 'round';
        
        // Slight glow effect
        ctx.shadowBlur = 6;
        ctx.shadowColor = `hsla(${hue}, 100%, 72%, 0.45)`;
        
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
    }
    
    ctx.shadowBlur = 0; // Reset shadow for next drawings
}
