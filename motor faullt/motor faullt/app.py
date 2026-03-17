import os
import random
import time
from flask import Flask, render_template, request, jsonify
from werkzeug.utils import secure_filename
import librosa
import numpy as np
from pydub import AudioSegment

app = Flask(__name__)

# Configuration
UPLOAD_FOLDER = os.path.join(os.path.dirname(__file__), 'uploads')
ALLOWED_EXTENSIONS = {'wav', 'mp3', 'ogg', 'webm'}
app.config['UPLOAD_FOLDER'] = UPLOAD_FOLDER
app.config['MAX_CONTENT_LENGTH'] = 16 * 1024 * 1024  # 16 MB limit

# Ensure upload directory exists
os.makedirs(UPLOAD_FOLDER, exist_ok=True)

def allowed_file(filename):
    return '.' in filename and \
           filename.rsplit('.', 1)[1].lower() in ALLOWED_EXTENSIONS

def predict_motor_state(filepath):
    """
    Extract audio features and predict motor state.
    """
    try:
        # Convert to wav if necessary
        if filepath.lower().endswith(('.webm', '.ogg', '.mp3')):
            audio = AudioSegment.from_file(filepath)
            wav_path = os.path.splitext(filepath)[0] + '.wav'
            audio.export(wav_path, format='wav')
            filepath = wav_path
        
        # Load audio file
        y, sr = librosa.load(filepath, sr=None)
        
        # Extract features
        rms = librosa.feature.rms(y=y).mean()
        spectral_centroid = librosa.feature.spectral_centroid(y=y, sr=sr).mean()
        spectral_rolloff = librosa.feature.spectral_rolloff(y=y, sr=sr).mean()
        zero_crossing_rate = librosa.feature.zero_crossing_rate(y).mean()
        
        # Compute spectrum (FFT)
        fft = np.fft.fft(y)
        freqs = np.fft.fftfreq(len(y), 1/sr)
        magnitude = np.abs(fft)
        # Take only positive frequencies
        pos_mask = freqs > 0
        freqs_pos = freqs[pos_mask]
        magnitude_pos = magnitude[pos_mask]
        # Downsample for visualization (take every 10th point to reduce data)
        step = max(1, len(freqs_pos) // 1000)
        spectrum_freqs = freqs_pos[::step]
        spectrum_magnitude = magnitude_pos[::step]
        
        # Extract waveform samples for visualization
        # Downsample waveform to max 2000 samples for frontend visualization
        waveform_step = max(1, len(y) // 2000)
        waveform_samples = y[::waveform_step].astype(float).tolist()
        
        # Normalize waveform to -1 to 1 range
        max_amp = np.max(np.abs(y))
        waveform_samples = [s / max_amp if max_amp > 0 else 0 for s in waveform_samples]
        
        # Calculate time axis for waveform
        waveform_time = np.arange(len(waveform_samples)) * waveform_step / sr
        waveform_time = waveform_time.tolist()
        
        # Dummy prediction logic (in real app, use ML model)
        # For demo, classify as Healthy if RMS is above threshold, else Faulty
        prediction = "Healthy" if rms > 0.05 else "Faulty"
        
        # Clean up converted file
        if filepath != os.path.splitext(filepath)[0] + '.wav' and os.path.exists(filepath):
            os.remove(filepath)
        
        return {
            'prediction': prediction,
            'features': {
                'rms_energy': float(rms),
                'spectral_centroid': float(spectral_centroid),
                'spectral_rolloff': float(spectral_rolloff),
                'zero_crossing_rate': float(zero_crossing_rate)
            },
            'spectrum': {
                'frequencies': [float(f) for f in spectrum_freqs.tolist()],
                'magnitudes': [float(m) for m in spectrum_magnitude.tolist()]
            },
            'waveform': {
                'samples': [float(s) for s in waveform_samples],
                'time': [float(t) for t in waveform_time],
                'duration': float(len(y) / sr)
            }
        }
    except Exception as e:
        print(f"Error processing audio: {e}")
        # Clean up any converted file
        wav_path = os.path.splitext(filepath)[0] + '.wav'
        if os.path.exists(wav_path):
            os.remove(wav_path)
        
        # Fallback to dummy prediction if audio processing fails
        return {
            'prediction': random.choice(["Healthy", "Faulty"]),
            'features': {
                'rms_energy': 0.0,
                'spectral_centroid': 0.0,
                'spectral_rolloff': 0.0,
                'zero_crossing_rate': 0.0
            },
            'spectrum': {
                'frequencies': [],
                'magnitudes': []
            },
            'waveform': {
                'samples': [],
                'time': [],
                'duration': 0.0
            }
        }

@app.route('/')
def index():
    return render_template('index.html')

@app.route('/predict', methods=['POST'])
def predict():
    # Check if the post request has the file part
    if 'audio' not in request.files:
        return jsonify({'error': 'No audio file part in the request'}), 400
    
    file = request.files['audio']
    
    # If the user does not select a file, the browser submits an
    # empty file without a filename.
    if file.filename == '':
        return jsonify({'error': 'No selected file'}), 400
        
    if file and allowed_file(file.filename):
        filename = secure_filename(file.filename)
        filepath = os.path.join(app.config['UPLOAD_FOLDER'], filename)
        
        try:
            file.save(filepath)
            
            # Predict motor state
            result = predict_motor_state(filepath)
            
            # Clean up the uploaded file to save space
            if os.path.exists(filepath):
                os.remove(filepath)
                
            return jsonify({
                'success': True,
                'prediction': result['prediction'],
                'features': result['features'],
                'spectrum': result['spectrum'],
                'waveform': result['waveform'],
                'message': f'Analysis complete. Motor state is {result["prediction"]}.'
            })
            
        except Exception as e:
            return jsonify({'error': str(e)}), 500
            
    return jsonify({'error': 'Invalid file type. Please upload an audio file.'}), 400

if __name__ == '__main__':
    # Run the app in debug mode on port 5000
    app.run(debug=True, host='0.0.0.0', port=5000)
