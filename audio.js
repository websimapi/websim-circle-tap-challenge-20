let audioCtx;
let successSound, failSound, startSound;
let backgroundMusicSource;
let backgroundMusicGain;
let analyser;
let beatDetector;
let isMusicPlaying = false;

const MAX_MUSIC_VOLUME = 0.3; // Keep background music from being too loud
const FADE_DURATION = 15; // 15 seconds
const MUSIC_DURATION = 140; // 140 seconds total length

class BeatDetector {
    constructor(analyserNode, options = {}) {
        this.analyser = analyserNode;
        this.analyser.fftSize = options.fftSize || 256;
        
        this.bassBinCount = Math.floor((options.bassFreqRange || 150) / (audioCtx.sampleRate / this.analyser.fftSize));
        this.dataArray = new Uint8Array(this.analyser.frequencyBinCount);
        
        this.threshold = options.threshold || 1.15;
        this.decay = options.decay || 0.98;
        this.historySize = 20;
        this.history = new Array(this.historySize).fill(0);
        this.historyIndex = 0;
        this.lastBeatTime = 0;
        this.beatCooldown = options.beatCooldown || 200; // ms
        
        this.peak = 0;
    }

    getBassLevel() {
        this.analyser.getByteFrequencyData(this.dataArray);
        let sum = 0;
        for (let i = 0; i < this.bassBinCount; i++) {
            sum += this.dataArray[i];
        }
        return sum / this.bassBinCount;
    }
    
    detectBeat() {
        const now = performance.now();
        if (now - this.lastBeatTime < this.beatCooldown) {
            this.peak *= this.decay;
            return false;
        }

        const bassLevel = this.getBassLevel();
        
        const average = this.history.reduce((a, b) => a + b, 0) / this.history.length;
        
        if (bassLevel > average * this.threshold && bassLevel > this.peak) {
            this.peak = bassLevel;
            this.lastBeatTime = now;
            this.history[this.historyIndex] = bassLevel;
            this.historyIndex = (this.historyIndex + 1) % this.historySize;
            return true;
        }
        
        this.peak *= this.decay;
        this.history[this.historyIndex] = bassLevel;
        this.historyIndex = (this.historyIndex + 1) % this.historySize;

        return false;
    }
}


export function initAudio() {
    if (!audioCtx && (window.AudioContext || window.webkitAudioContext)) {
        const AudioContext = window.AudioContext || window.webkitAudioContext;
        audioCtx = new AudioContext();

        const loadSound = (url) => {
            return fetch(url)
                .then(response => response.arrayBuffer())
                .then(buffer => audioCtx.decodeAudioData(buffer));
        };

        const createSoundPlayer = (buffer) => () => {
            if (audioCtx.state === 'suspended') audioCtx.resume();
            const source = audioCtx.createBufferSource();
            source.buffer = buffer;
            source.connect(audioCtx.destination);
            source.start(0);
        };

        Promise.all([
            loadSound('success.mp3'),
            loadSound('fail.mp3'),
            loadSound('start_sound.mp3')
        ]).then(([successBuffer, failBuffer, startBuffer]) => {
            successSound = createSoundPlayer(successBuffer);
            failSound = createSoundPlayer(failBuffer);
            startSound = createSoundPlayer(startBuffer);
        }).catch(e => console.error("Error loading audio:", e));
    }
}

export function getAnalyserData() {
    if (analyser && beatDetector) {
        const dataArray = new Uint8Array(analyser.frequencyBinCount);
        analyser.getByteFrequencyData(dataArray);
        return dataArray;
    }
    return null;
}

async function setupBackgroundMusic() {
    if (!audioCtx) initAudio();
    if (!audioCtx || backgroundMusicSource) return;

    try {
        const response = await fetch('/Infinite Orbit - Track 1 (Extended 2) - Sonauto.ogg');
        const arrayBuffer = await response.arrayBuffer();
        const audioBuffer = await audioCtx.decodeAudioData(arrayBuffer);

        backgroundMusicSource = audioCtx.createBufferSource();
        backgroundMusicSource.buffer = audioBuffer;
        backgroundMusicSource.loop = true;

        backgroundMusicGain = audioCtx.createGain();
        backgroundMusicGain.gain.value = 0; // Start at 0 volume

        analyser = audioCtx.createAnalyser();
        beatDetector = new BeatDetector(analyser);

        // Connect nodes: source -> analyser -> gain -> destination
        backgroundMusicSource.connect(analyser);
        analyser.connect(backgroundMusicGain);
        backgroundMusicGain.connect(audioCtx.destination);

    } catch (e) {
        console.error("Error loading background music:", e);
    }
}


export async function playBackgroundMusic() {
    if (isMusicPlaying) return;
    isMusicPlaying = true; // Set immediately to prevent multiple calls

    if (!backgroundMusicSource) {
        await setupBackgroundMusic();
    }
    
    if (!audioCtx || !backgroundMusicSource) return;

    if (audioCtx.state === 'suspended') {
        await audioCtx.resume();
    }

    backgroundMusicSource.start(0);

    const scheduleFades = () => {
        const now = audioCtx.currentTime;
        
        // Cancel any previously scheduled automations
        backgroundMusicGain.gain.cancelScheduledValues(now);

        // Initial fade-in
        backgroundMusicGain.gain.setValueAtTime(0, now);
        backgroundMusicGain.gain.linearRampToValueAtTime(MAX_MUSIC_VOLUME, now + FADE_DURATION);

        // Schedule fade-out and fade-in for subsequent loops for a long time
        for (let i = 0; i < 100; i++) { // Schedule for ~4 hours
            const loopStartTime = now + (i * MUSIC_DURATION);
            
            // Time points for the current loop
            const currentFadeOutStartTime = loopStartTime + MUSIC_DURATION - FADE_DURATION;
            const currentFadeOutEndTime = loopStartTime + MUSIC_DURATION;

            // Time points for the next loop's fade-in
            const nextFadeInStartTime = currentFadeOutEndTime;
            const nextFadeInEndTime = nextFadeInStartTime + FADE_DURATION;

            // Schedule the fade-out at the end of the current loop
            // We use setValueAtTime to ensure the volume is at max before the ramp starts
            backgroundMusicGain.gain.setValueAtTime(MAX_MUSIC_VOLUME, currentFadeOutStartTime);
            backgroundMusicGain.gain.linearRampToValueAtTime(0, currentFadeOutEndTime);
            
            // Schedule the fade-in for the beginning of the next loop
            backgroundMusicGain.gain.setValueAtTime(0, nextFadeInStartTime);
            backgroundMusicGain.gain.linearRampToValueAtTime(MAX_MUSIC_VOLUME, nextFadeInEndTime);
        }
    };
    
    scheduleFades();
}


export function checkForBeat() {
    if (beatDetector) {
        return beatDetector.detectBeat();
    }
    return false;
}


export function playSuccess() {
    if (successSound) successSound();
}

export function playFail() {
    if (failSound) failSound();
}

export function playStart() {
    if (startSound) startSound();
}