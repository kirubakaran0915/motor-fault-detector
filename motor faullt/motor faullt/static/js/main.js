document.addEventListener('DOMContentLoaded', () => {
    // Tab Switching Logic
    const tabBtns = document.querySelectorAll('.tab-btn');
    const tabPanes = document.querySelectorAll('.tab-pane');

    tabBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            tabBtns.forEach(b => b.classList.remove('active'));
            tabPanes.forEach(p => p.classList.remove('active'));
            btn.classList.add('active');
            const targetId = btn.getAttribute('data-tab');
            document.getElementById(targetId).classList.add('active');
        });
    });

    // --- UPLOAD LOGIC ---
    const dropZone = document.getElementById('drop-zone');
    const fileInput = document.getElementById('file-input');
    const fileNameDisplay = document.getElementById('file-name-display');
    const uploadBtn = document.getElementById('upload-btn');
    let currentFile = null;

    ['dragenter', 'dragover', 'dragleave', 'drop'].forEach(eventName => {
        dropZone.addEventListener(eventName, preventDefaults, false);
    });

    function preventDefaults(e) {
        e.preventDefault();
        e.stopPropagation();
    }

    ['dragenter', 'dragover'].forEach(eventName => {
        dropZone.addEventListener(eventName, () => dropZone.classList.add('dragover'), false);
    });

    ['dragleave', 'drop'].forEach(eventName => {
        dropZone.addEventListener(eventName, () => dropZone.classList.remove('dragover'), false);
    });

    dropZone.addEventListener('drop', (e) => {
        const dt = e.dataTransfer;
        handleFiles(dt.files);
    });

    fileInput.addEventListener('change', function () {
        handleFiles(this.files);
    });

    function handleFiles(files) {
        if (files.length > 0) {
            const file = files[0];
            if (file.type.startsWith('audio/')) {
                currentFile = file;
                fileNameDisplay.textContent = `Selected: ${file.name}`;
                uploadBtn.disabled = false;
            } else {
                alert('Please upload an audio file.');
            }
        }
    }

    uploadBtn.addEventListener('click', () => {
        if (currentFile) {
            sendAudioToAPI(currentFile);
        }
    });

    // --- RECORDING LOGIC ---
    const micBtn = document.getElementById('mic-btn');
    const recordStatus = document.getElementById('record-status');
    const progressBar = document.getElementById('record-progress');
    const recordTimer = document.getElementById('record-timer');

    let mediaRecorder;
    let audioChunks = [];
    let isRecording = false;
    let recTimerInterval;
    const RECORD_DURATION = 10;
    let recordedAudioUrl = null;

    micBtn.addEventListener('click', async () => {
        if (isRecording) {
            stopRecording();
            return;
        }

        try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            mediaRecorder = new MediaRecorder(stream);
            audioChunks = [];

            mediaRecorder.ondataavailable = (event) => {
                if (event.data.size > 0) audioChunks.push(event.data);
            };

            mediaRecorder.onstop = () => {
                const audioBlob = new Blob(audioChunks, { type: 'audio/webm' });
                const audioFile = new File([audioBlob], "recorded_motor_sound.webm", { type: 'audio/webm' });
                
                // Create blob URL for playback
                recordedAudioUrl = URL.createObjectURL(audioBlob);
                const audioElement = document.getElementById('recorded-audio');
                audioElement.src = recordedAudioUrl;
                document.getElementById('audio-playback-section').style.display = 'block';
                
                sendAudioToAPI(audioFile);
                stream.getTracks().forEach(track => track.stop());
            };

            isRecording = true;
            micBtn.classList.add('recording');
            micBtn.innerHTML = '<i class="fas fa-stop"></i>';
            recordStatus.textContent = 'Recording acoustic signature...';

            mediaRecorder.start();
            startTimer();

            setTimeout(() => {
                if (isRecording) stopRecording();
            }, RECORD_DURATION * 1000);

        } catch (err) {
            console.error('Error accessing microphone:', err);
            alert('Could not access microphone. Please ensure permissions are granted.');
        }
    });

    function startTimer() {
        let seconds = 0;
        progressBar.style.width = '0%';
        recordTimer.textContent = `00:00 / 00:${RECORD_DURATION}`;

        recTimerInterval = setInterval(() => {
            seconds += 0.1;
            if (seconds >= RECORD_DURATION) clearInterval(recTimerInterval);
            const percent = (seconds / RECORD_DURATION) * 100;
            progressBar.style.width = `${percent}%`;
            const displaySecs = Math.floor(seconds);
            recordTimer.textContent = `00:${displaySecs.toString().padStart(2, '0')} / 00:${RECORD_DURATION}`;
        }, 100);
    }

    function stopRecording() {
        if (mediaRecorder && mediaRecorder.state !== 'inactive') mediaRecorder.stop();
        clearInterval(recTimerInterval);
        isRecording = false;
        micBtn.classList.remove('recording');
        micBtn.innerHTML = '<i class="fas fa-microphone"></i>';
        recordStatus.textContent = 'Processing Recording...';
        progressBar.style.width = '100%';
    }

    // --- API COMMUNICATION ---
    const loadingOverlay = document.getElementById('loading-overlay');
    const resultsPanel = document.getElementById('results-panel');
    const resultText = document.getElementById('result-text');
    const resultDesc = document.getElementById('result-desc');
    const resultIconFa = document.getElementById('result-icon-fa');
    const resetBtn = document.getElementById('reset-btn');

    async function sendAudioToAPI(file) {
        loadingOverlay.classList.remove('hidden');
        resultsPanel.classList.add('hidden');

        const formData = new FormData();
        formData.append('audio', file);

        try {
            const response = await fetch('/predict', {
                method: 'POST',
                body: formData
            });

            const data = await response.json();

            if (response.ok) {
                // ✅ FIX: safely read prediction from all possible response shapes
                const prediction = data.prediction
                    ?? data.result
                    ?? data.label
                    ?? data.status
                    ?? 'Unknown';

                // ✅ FIX: safely read probabilities (won't crash if missing)
                const probs = data.probabilities ?? data.probability ?? {};
                const healthyProb = probs.healthy ?? probs.Healthy ?? null;
                const faultyProb  = probs.faulty  ?? probs.Faulty  ?? null;

                // ✅ FIX: safely read extra fields
                const confidence = data.confidence ?? null;
                const model      = data.model      ?? null;
                const duration   = data.duration   ?? null;
                const features   = data.features   ?? {};
                const spectrum   = data.spectrum   ?? { frequencies: [], magnitudes: [] };
                const waveform   = data.waveform   ?? { samples: [], time: [], duration: 0 };

                displayResult(prediction, healthyProb, faultyProb, confidence, model, duration, features, spectrum, waveform);
            } else {
                throw new Error(data.error || 'Prediction failed');
            }
        } catch (error) {
            console.error('API Error:', error);
            alert(`Error: ${error.message}`);
            loadingOverlay.classList.add('hidden');

            if (!isRecording) {
                recordStatus.textContent = 'Ready to Record';
                progressBar.style.width = '0%';
                recordTimer.textContent = `00:00 / 00:${RECORD_DURATION}`;
            }
        }
    }

    // ✅ FIX: displayResult now handles Healthy, Faulty, Moderate, Risk — and unknown values
    function displayResult(status, healthyProb, faultyProb, confidence, model, duration, features = {}, spectrum = { frequencies: [], magnitudes: [] }, waveform = { samples: [], time: [], duration: 0 }) {
        loadingOverlay.classList.add('hidden');

        // Reset classes
        resultsPanel.className = 'glass-panel results-panel';

        // Normalize status to handle case differences
        const normalized = (status || '').trim().toLowerCase();

        if (normalized === 'healthy') {
            resultsPanel.classList.add('state-healthy');
            resultIconFa.className = 'fas fa-check-circle';
            resultText.textContent = 'Healthy';
            resultDesc.textContent = 'Motor acoustic profile is completely normal. No anomalies detected.';

        } else if (normalized === 'faulty') {
            // ✅ FIX: added missing 'Faulty' case — this was causing the crash
            resultsPanel.classList.add('state-risk');
            resultIconFa.className = 'fas fa-times-circle';
            resultText.textContent = 'Faulty';
            resultDesc.textContent = 'Critical anomalies detected! High risk of motor failure. Immediate inspection required.';

        } else if (normalized === 'moderate') {
            resultsPanel.classList.add('state-moderate');
            resultIconFa.className = 'fas fa-exclamation-triangle';
            resultText.textContent = 'Moderate';
            resultDesc.textContent = 'Slight deviations detected in the acoustic signature. Schedule maintenance soon.';

        } else if (normalized === 'risk') {
            resultsPanel.classList.add('state-risk');
            resultIconFa.className = 'fas fa-times-circle';
            resultText.textContent = 'Risk';
            resultDesc.textContent = 'Critical anomalies detected! High risk of motor failure. Immediate inspection required.';

        } else {
            // ✅ FIX: safe fallback for any unexpected value from backend
            resultsPanel.classList.add('state-moderate');
            resultIconFa.className = 'fas fa-question-circle';
            resultText.textContent = status || 'Unknown';
            resultDesc.textContent = 'Unexpected result from server. Please try again.';
        }

        // ✅ FIX: show probability bars only if data exists (won't crash if missing)
        const healthyBar = document.getElementById('healthyBar');
        const faultyBar  = document.getElementById('faultyBar');
        const healthyPct = document.getElementById('healthyPct');
        const faultyPct  = document.getElementById('faultyPct');

        if (healthyBar && healthyProb !== null) {
            const h = Math.round(healthyProb * 100);
            healthyBar.style.width = h + '%';
            if (healthyPct) healthyPct.textContent = h + '%';
        }
        if (faultyBar && faultyProb !== null) {
            const f = Math.round(faultyProb * 100);
            faultyBar.style.width = f + '%';
            if (faultyPct) faultyPct.textContent = f + '%';
        }

        // ✅ FIX: show confidence/model/duration only if elements exist
        const confEl = document.getElementById('metaConfidence');
        const modelEl = document.getElementById('metaModel');
        const durEl   = document.getElementById('metaDuration');

        if (confEl && confidence !== null) confEl.textContent = (confidence * 100).toFixed(1) + '%';
        if (modelEl && model !== null)      modelEl.textContent = model;
        if (durEl && duration !== null)     durEl.textContent = parseFloat(duration).toFixed(2) + 's';

        // Display audio features
        const rmsEl = document.getElementById('rms-energy');
        const centroidEl = document.getElementById('spectral-centroid');
        const rolloffEl = document.getElementById('spectral-rolloff');
        const zcrEl = document.getElementById('zero-crossing-rate');

        if (rmsEl) rmsEl.textContent = features.rms_energy ? features.rms_energy.toFixed(4) : '-';
        if (centroidEl) centroidEl.textContent = features.spectral_centroid ? features.spectral_centroid.toFixed(2) : '-';
        if (rolloffEl) rolloffEl.textContent = features.spectral_rolloff ? features.spectral_rolloff.toFixed(2) : '-';
        if (zcrEl) zcrEl.textContent = features.zero_crossing_rate ? features.zero_crossing_rate.toFixed(4) : '-';

        // Plot spectrum analysis
        plotSpectrum(spectrum.frequencies, spectrum.magnitudes);

        resultsPanel.classList.remove('hidden');
    }

    // Function to plot waveform
    function plotWaveform(samples, time, duration) {
        const canvas = document.getElementById('waveform-chart');
        if (!canvas) return;
        
        const ctx = canvas.getContext('2d');
        const width = canvas.width;
        const height = canvas.height;
        
        // Clear canvas
        ctx.clearRect(0, 0, width, height);
        
        // Draw background
        ctx.fillStyle = 'rgba(15, 23, 42, 0.5)';
        ctx.fillRect(0, 0, width, height);
        
        // Draw center line
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, height / 2);
        ctx.lineTo(width, height / 2);
        ctx.stroke();
        
        if (samples.length === 0) return;
        
        // Calculate display parameters
        const pixelsPerSample = width / samples.length;
        const centerY = height / 2;
        const scaleFactor = (height * 0.9) / 2;
        
        // Create gradient for waveform
        const gradient = ctx.createLinearGradient(0, 0, width, 0);
        gradient.addColorStop(0, 'rgba(59, 130, 246, 1)');      // Blue
        gradient.addColorStop(0.25, 'rgba(168, 85, 247, 1)');   // Purple
        gradient.addColorStop(0.5, 'rgba(236, 72, 153, 1)');    // Pink
        gradient.addColorStop(0.75, 'rgba(34, 197, 94, 1)');    // Green
        gradient.addColorStop(1, 'rgba(251, 146, 60, 1)');      // Orange
        
        // Draw colorful waveform as bands
        ctx.fillStyle = gradient;
        ctx.globalAlpha = 0.3;
        
        ctx.beginPath();
        for (let i = 0; i < samples.length; i++) {
            const x = i * pixelsPerSample;
            const sample = samples[i] || 0;
            const amplitude = Math.min(Math.abs(sample), 1);
            const barHeight = amplitude * scaleFactor;
            
            if (i === 0) {
                ctx.moveTo(x, centerY);
            } else {
                ctx.lineTo(x, centerY);
            }
        }
        ctx.lineTo(width, centerY);
        ctx.fill();
        
        // Draw waveform line
        ctx.globalAlpha = 1;
        ctx.strokeStyle = gradient;
        ctx.lineWidth = 2;
        ctx.beginPath();
        
        for (let i = 0; i < samples.length; i++) {
            const x = i * pixelsPerSample;
            const sample = samples[i] || 0;
            const y = centerY - (sample * scaleFactor);
            
            if (i === 0) {
                ctx.moveTo(x, y);
            } else {
                ctx.lineTo(x, y);
            }
        }
        ctx.stroke();
        
        // Draw amplitude bars with color gradient
        ctx.globalAlpha = 0.6;
        const barSpacing = Math.max(1, Math.floor(samples.length / 100));
        
        for (let i = 0; i < samples.length; i += barSpacing) {
            const x = i * pixelsPerSample;
            const sample = samples[i] || 0;
            const amplitude = Math.min(Math.abs(sample), 1);
            const barHeight = amplitude * scaleFactor;
            
            // Color based on amplitude
            const hue = (amplitude * 360);
            ctx.fillStyle = `hsl(${hue}, 100%, 50%)`;
            
            ctx.fillRect(x, centerY - barHeight, pixelsPerSample - 1, barHeight * 2);
        }
        
        // Draw border
        ctx.globalAlpha = 1;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.3)';
        ctx.lineWidth = 2;
        ctx.strokeRect(0, 0, width, height);
    }

    // Function to plot the spectrum as an interactive wave
    function plotSpectrum(frequencies, magnitudes) {
        const canvas = document.getElementById('spectrum-chart');
        if (!canvas) {
            console.error('Canvas not found');
            return;
        }
        
        // Set canvas dimensions
        const width = 800;
        const height = 400;
        canvas.width = width;
        canvas.height = height;
        
        const ctx = canvas.getContext('2d');
        
        console.log('plotSpectrum - Frequencies:', frequencies?.length, 'Magnitudes:', magnitudes?.length);
        
        // Check data validity
        if (!frequencies || !magnitudes || frequencies.length === 0 || magnitudes.length === 0) {
            console.warn('No valid spectrum data');
            ctx.fillStyle = '#0f172a';
            ctx.fillRect(0, 0, width, height);
            ctx.fillStyle = '#999';
            ctx.font = '14px Arial';
            ctx.fillText('No spectrum data', 20, 30);
            return;
        }
        
        // Draw dark background
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(0, 0, width, height);
        
        // Filter frequencies up to 5000 Hz
        const filtered = frequencies.map((f, i) => ({
            f: parseFloat(f),
            m: parseFloat(magnitudes[i] || 0)
        })).filter(item => item.f <= 5000 && item.f > 0);
        
        console.log('Filtered data points:', filtered.length);
        
        if (filtered.length === 0) {
            console.warn('No filtered frequency data');
            return;
        }
        
        const freqs = filtered.map(item => item.f);
        const mags = filtered.map(item => item.m);
        
        // Normalize magnitudes with logarithmic scaling for better visibility
        const maxMag = Math.max(...mags);
        const minMag = Math.min(...mags);
        
        // Use logarithmic scale for better distribution
        const logMags = mags.map(m => {
            if (m <= 0) return 0;
            return Math.log10(m + 1) / Math.log10(maxMag + 1);
        });
        
        const maxWaveHeight = height * 0.85;
        const normalizedMags = logMags.map(m => Math.max(0, m * maxWaveHeight));
        
        const centerY = height - 40;
        const pixelsPerSample = width / (normalizedMags.length - 1 || 1);
        
        // Draw grid lines
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
        ctx.lineWidth = 1;
        for (let i = 0; i <= 5; i++) {
            const y = (height / 5) * i;
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(width, y);
            ctx.stroke();
        }
        
        // Create vertical gradient for smooth color transition
        const fillGradient = ctx.createLinearGradient(0, centerY - maxWaveHeight, 0, centerY);
        fillGradient.addColorStop(0, 'rgba(99, 130, 246, 0.95)');    // Strong Blue
        fillGradient.addColorStop(0.15, 'rgba(168, 85, 247, 0.9)');  // Purple
        fillGradient.addColorStop(0.35, 'rgba(236, 72, 153, 0.85)'); // Pink
        fillGradient.addColorStop(0.65, 'rgba(34, 197, 94, 0.85)');  // Green
        fillGradient.addColorStop(0.85, 'rgba(251, 146, 60, 0.9)');  // Orange
        fillGradient.addColorStop(1, 'rgba(59, 130, 246, 0.8)');     // Blue
        
        // ===== DRAW SPECTRUM AS FILLED WAVE (Main Visual) =====
        ctx.fillStyle = fillGradient;
        ctx.beginPath();
        ctx.moveTo(0, centerY);  // Start at bottom left
        
        // Draw smooth Bezier curve through data points
        for (let i = 0; i < normalizedMags.length; i++) {
            const x = i * pixelsPerSample;
            const y = centerY - normalizedMags[i];
            
            if (i === 0) {
                ctx.lineTo(x, y);
            } else if (i < normalizedMags.length - 1) {
                // Use quadratic curve for smooth wave
                const nextX = (i + 1) * pixelsPerSample;
                const nextY = centerY - normalizedMags[i + 1];
                const cpX = (x + nextX) / 2;
                const cpY = (y + nextY) / 2;
                ctx.quadraticCurveTo(x, y, cpX, cpY);
            } else {
                ctx.lineTo(x, y);
            }
        }
        
        ctx.lineTo(width, centerY);
        ctx.closePath();
        ctx.fill();
        
        // ===== DRAW GLOWING/SHADOW LAYERS =====
        for (let shadow = 4; shadow > 0; shadow--) {
            const shadowGradient = ctx.createLinearGradient(0, 0, width, 0);
            shadowGradient.addColorStop(0, `rgba(99, 130, 246, ${0.15 / shadow})`);
            shadowGradient.addColorStop(0.25, `rgba(168, 85, 247, ${0.15 / shadow})`);
            shadowGradient.addColorStop(0.5, `rgba(236, 72, 153, ${0.15 / shadow})`);
            shadowGradient.addColorStop(0.75, `rgba(34, 197, 94, ${0.15 / shadow})`);
            shadowGradient.addColorStop(1, `rgba(251, 146, 60, ${0.15 / shadow})`);
            
            ctx.strokeStyle = shadowGradient;
            ctx.lineWidth = 12 + shadow * 2;
            ctx.lineJoin = 'round';
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(0, centerY - normalizedMags[0]);
            
            for (let i = 1; i < normalizedMags.length; i++) {
                const x = i * pixelsPerSample;
                const y = centerY - normalizedMags[i];
                ctx.lineTo(x, y);
            }
            ctx.stroke();
        }
        
        // ===== DRAW BRIGHT MAIN LINE =====
        const lineGradient = ctx.createLinearGradient(0, 0, width, 0);
        lineGradient.addColorStop(0, 'rgb(99, 130, 246)');
        lineGradient.addColorStop(0.25, 'rgb(168, 85, 247)');
        lineGradient.addColorStop(0.5, 'rgb(236, 72, 153)');
        lineGradient.addColorStop(0.75, 'rgb(34, 197, 94)');
        lineGradient.addColorStop(1, 'rgb(251, 146, 60)');
        
        ctx.strokeStyle = lineGradient;
        ctx.lineWidth = 4;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(0, centerY - normalizedMags[0]);
        
        for (let i = 1; i < normalizedMags.length; i++) {
            const x = i * pixelsPerSample;
            const y = centerY - normalizedMags[i];
            ctx.lineTo(x, y);
        }
        ctx.stroke();
        
        // ===== DRAW FREQUENCY LABELS =====
        ctx.fillStyle = '#64748b';
        ctx.font = 'bold 12px Arial';
        ctx.textAlign = 'center';
        const labelInterval = Math.ceil(freqs.length / 8);
        
        for (let i = 0; i < freqs.length; i += labelInterval) {
            const x = i * pixelsPerSample;
            if (x < width - 20) {
                ctx.fillText(Math.round(freqs[i]) + ' Hz', x, height - 8);
            }
        }
        
        // ===== DRAW MAGNITUDE LABEL =====
        ctx.save();
        ctx.translate(10, centerY * 0.5);
        ctx.rotate(-Math.PI / 2);
        ctx.fillStyle = '#64748b';
        ctx.font = 'bold 12px Arial';
        ctx.textAlign = 'center';
        ctx.fillText('Magnitude', 0, 0);
        ctx.restore();
        
        // ===== DRAW BORDER =====
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.6)';
        ctx.lineWidth = 2;
        ctx.strokeRect(0, 0, width, height);
        
        console.log('Spectrum wave drawn with', normalizedMags.length, 'data points');
    }

    // Helper function to find peaks in the spectrum
    function findPeaks(magnitudes, frequencies) {
        const peaks = [];
        const threshold = 0.3; // 30% of max magnitude
        
        for (let i = 1; i < magnitudes.length - 1; i++) {
            if (magnitudes[i] > threshold && 
                magnitudes[i] > magnitudes[i-1] && 
                magnitudes[i] > magnitudes[i+1]) {
                peaks.push({
                    freq: frequencies[i],
                    mag: magnitudes[i]
                });
            }
        }
        
        // Return top 5 peaks
        return peaks.sort((a, b) => b.mag - a.mag).slice(0, 5);
    }

    // Helper function to create frequency bands
    function createFrequencyBands(frequencies, magnitudes) {
        const bands = { low: [], mid: [], high: [] };
        
        frequencies.forEach((freq, index) => {
            const mag = magnitudes[index];
            if (freq <= 500) {
                bands.low.push(mag);
                bands.mid.push(null);
                bands.high.push(null);
            } else if (freq <= 2000) {
                bands.low.push(null);
                bands.mid.push(mag);
                bands.high.push(null);
            } else {
                bands.low.push(null);
                bands.mid.push(null);
                bands.high.push(mag);
            }
        });
        
        return bands;
    }

    // Reset button
    resetBtn.addEventListener('click', () => {
        resultsPanel.classList.add('hidden');

        fileInput.value = '';
        currentFile = null;
        fileNameDisplay.textContent = '';
        uploadBtn.disabled = true;

        recordStatus.textContent = 'Ready to Record';
        progressBar.style.width = '0%';
        recordTimer.textContent = `00:00 / 00:${RECORD_DURATION}`;
        
        // Hide and reset audio playback
        document.getElementById('audio-playback-section').style.display = 'none';
        if (recordedAudioUrl) {
            URL.revokeObjectURL(recordedAudioUrl);
            recordedAudioUrl = null;
        }
        const audioElement = document.getElementById('recorded-audio');
        audioElement.src = '';
        
        // Clear spectrum canvas
        const spectrumCanvas = document.getElementById('spectrum-chart');
        if (spectrumCanvas) {
            const ctx = spectrumCanvas.getContext('2d');
            ctx.clearRect(0, 0, spectrumCanvas.width, spectrumCanvas.height);
        }
    });

});