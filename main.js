import { BrowserMultiFormatReader } from '@zxing/library';

// ==========================================================================
// Constants and Configuration
// ==========================================================================
const BARCODE_FORMAT_MAP = {
  0: 'AZTEC',
  1: 'CODABAR',
  2: 'CODE 39',
  3: 'CODE 93',
  4: 'CODE 128',
  5: 'DATA MATRIX',
  6: 'EAN 8',
  7: 'EAN 13',
  8: 'ITF (Interleaved 2 of 5)',
  9: 'MAXICODE',
  10: 'PDF 417',
  11: 'QR CODE',
  12: 'RSS 14',
  13: 'RSS EXPANDED',
  14: 'UPC A',
  15: 'UPC E',
  16: 'UPC EAN EXTENSION'
};

const METADATA_TYPE_MAP = {
  0: 'Other',
  1: 'Orientation (degrees)',
  2: 'Byte Segments',
  3: 'Error Correction Level',
  4: 'Issue Number',
  5: 'Suggested Price',
  6: 'Possible Country',
  7: 'UPC/EAN Extension',
  8: 'PDF417 Extra Metadata',
  9: 'Structured Append Sequence',
  10: 'Structured Append Parity'
};

// ==========================================================================
// Application State
// ==========================================================================
let codeReader = null;
let selectedDeviceId = null;
let isCameraActive = false;
let videoDevices = [];
let scanHistory = [];

// ==========================================================================
// Initialization
// ==========================================================================
document.addEventListener('DOMContentLoaded', () => {
  console.log('Application started. Initializing ZXing Reader...');
  // Initialize ZXing Reader
  codeReader = new BrowserMultiFormatReader();
  
  // Load Scan History from LocalStorage
  loadHistory();
  console.log('Local history loaded.');
  
  // Setup Event Listeners
  setupTabSystem();
  setupCameraSystem();
  setupFileUploadSystem();
  setupUrlScanSystem();
  setupResultViewHelpers();
  
  // Setup Log Console Clear button
  document.getElementById('btn-clear-logs').addEventListener('click', () => {
    document.getElementById('log-console').innerHTML = '';
  });
  
  // Update system status
  updateSystemStatus('System Ready', 'green');
});

// ==========================================================================
// Tab Switcher Logic
// ==========================================================================
function setupTabSystem() {
  const tabs = document.querySelectorAll('.tab-btn');
  const contents = document.querySelectorAll('.tab-content');
  
  tabs.forEach(tab => {
    tab.addEventListener('click', () => {
      const targetTab = tab.getAttribute('data-tab');
      
      // Stop camera if active when switching away from camera tab
      if (targetTab !== 'camera' && isCameraActive) {
        stopCameraScan();
      }
      
      // Toggle active states
      tabs.forEach(t => t.classList.remove('active'));
      contents.forEach(c => c.classList.remove('active'));
      
      tab.classList.add('active');
      document.getElementById(`tab-${targetTab}`).classList.add('active');
      
      // Auto-start camera if switching to camera tab (only if we had it running or user wants it)
      if (targetTab === 'camera' && !isCameraActive && videoDevices.length > 0) {
        // We let user manually trigger to avoid prompt annoyances, or auto start. Let's let user trigger it.
      }
    });
  });
}

// ==========================================================================
// Live Camera Scanner System
// ==========================================================================
function setupCameraSystem() {
  const btnStart = document.getElementById('btn-start-camera');
  const btnStop = document.getElementById('btn-stop-camera');
  const cameraSelect = document.getElementById('camera-select');
  
  // Try to enumerate cameras on load (permissions might be cached)
  codeReader.listVideoInputDevices()
    .then(devices => {
      const hasLabels = devices.some(d => d.label);
      if (devices.length > 0 && hasLabels) {
        videoDevices = devices;
        populateCameraDropdown(devices);
      } else {
        cameraSelect.innerHTML = '<option value="">Tap "Start Camera Scan" to select camera</option>';
      }
    })
    .catch(err => {
      console.debug('Initial enumeration failed (expected if permissions not granted):', err);
      cameraSelect.innerHTML = '<option value="">Tap "Start Camera Scan" to select camera</option>';
    });
  
  // Change device selection
  cameraSelect.addEventListener('change', () => {
    selectedDeviceId = cameraSelect.value;
    if (isCameraActive) {
      // Restart scanning with new camera
      stopCameraScan();
      startCameraScan();
    }
  });
  
  // Button Start
  btnStart.addEventListener('click', () => {
    if (videoDevices.length === 0 || !selectedDeviceId) {
      ensureCameraPermissionsAndEnumerate()
        .then(deviceId => {
          if (deviceId) {
            startCameraScan();
          } else {
            showToast('No camera selected or available.', 'error');
          }
        })
        .catch(err => {
          console.error(err);
          showToast('Camera access denied or no camera available. Please allow camera permissions in browser settings.', 'error');
        });
    } else {
      startCameraScan();
    }
  });
  
  // Button Stop
  btnStop.addEventListener('click', () => {
    stopCameraScan();
  });
}

function populateCameraDropdown(devices) {
  const cameraSelect = document.getElementById('camera-select');
  cameraSelect.innerHTML = '';
  
  devices.forEach((device, index) => {
    const option = document.createElement('option');
    option.value = device.deviceId;
    option.text = device.label || `Camera ${index + 1} (ID: ${device.deviceId.slice(0, 5)}...)`;
    cameraSelect.appendChild(option);
  });
  
  // Auto-select the last camera (usually back camera on iPad/mobiles)
  let backCameraIndex = devices.findIndex(d => d.label && (d.label.toLowerCase().includes('back') || d.label.toLowerCase().includes('environment')));
  if (backCameraIndex === -1 && devices.length > 1) {
    backCameraIndex = 1;
  } else if (backCameraIndex === -1) {
    backCameraIndex = 0;
  }
  
  cameraSelect.selectedIndex = backCameraIndex;
  selectedDeviceId = devices[backCameraIndex].deviceId;
}

function ensureCameraPermissionsAndEnumerate() {
  updateSystemStatus('Requesting Camera...', 'orange');
  
  return navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } })
    .then(stream => {
      // Release temporary stream
      stream.getTracks().forEach(track => track.stop());
      
      // Enumerate now that permissions are granted
      return codeReader.listVideoInputDevices();
    })
    .then(devices => {
      videoDevices = devices;
      
      if (devices.length === 0) {
        throw new Error('No cameras detected.');
      }
      
      populateCameraDropdown(devices);
      updateSystemStatus('System Ready', 'green');
      return selectedDeviceId;
    })
    .catch(err => {
      updateSystemStatus('System Ready', 'green');
      throw err;
    });
}

function startCameraScan() {
  const videoElement = document.getElementById('scanner-video');
  const placeholder = document.getElementById('camera-placeholder');
  const btnStart = document.getElementById('btn-start-camera');
  const btnStop = document.getElementById('btn-stop-camera');
  const statusText = document.querySelector('#camera-status span:last-child');
  const statusPulse = document.querySelector('.status-pulse');
  
  updateSystemStatus('Starting Camera...', 'orange');
  statusText.textContent = 'Starting...';
  
  codeReader.decodeFromVideoDevice(selectedDeviceId, videoElement, (result, error) => {
    if (result) {
      playSuccessBeep();
      triggerHaptic();
      handleDecodeSuccess(result, 'Live Camera');
      
      // Briefly show scan feedback in status bar
      statusText.textContent = 'Decoded successfully!';
      setTimeout(() => {
        if (isCameraActive) {
          statusText.textContent = 'Scanning...';
        }
      }, 1500);
    }
    
    // Ignore normal "not found" errors which occur on every frame when no barcode is in frame
    if (error && !(error.name === 'NotFoundException' || error.message?.includes('No MultiFormatReader'))) {
      // Only log genuine unexpected errors
      console.debug('Scan Frame Error:', error);
    }
  })
  .then(() => {
    isCameraActive = true;
    placeholder.style.opacity = 0;
    setTimeout(() => {
      if (isCameraActive) placeholder.style.display = 'none';
    }, 300);
    
    btnStart.disabled = true;
    btnStop.disabled = false;
    statusText.textContent = 'Scanning...';
    statusPulse.classList.add('active');
    updateSystemStatus('Live Scanning', 'green');
    showToast('Camera active. Point at a barcode!', 'info');
  })
  .catch(err => {
    console.error('Failed to start camera scan:', err);
    stopCameraScan();
    showToast(`Camera start failed: ${err.message || err}`, 'error');
    updateSystemStatus('System Ready', 'green');
  });
}

function stopCameraScan() {
  const placeholder = document.getElementById('camera-placeholder');
  const btnStart = document.getElementById('btn-start-camera');
  const btnStop = document.getElementById('btn-stop-camera');
  const statusText = document.querySelector('#camera-status span:last-child');
  const statusPulse = document.querySelector('.status-pulse');
  
  if (codeReader) {
    codeReader.reset();
  }
  
  isCameraActive = false;
  placeholder.style.display = 'flex';
  setTimeout(() => {
    placeholder.style.opacity = 1;
  }, 50);
  
  btnStart.disabled = false;
  btnStop.disabled = true;
  statusText.textContent = 'Standby';
  statusPulse.classList.remove('active');
  updateSystemStatus('System Ready', 'green');
}

// ==========================================================================
// File Upload System
// ==========================================================================
function setupFileUploadSystem() {
  const dropZone = document.getElementById('drop-zone');
  const fileInput = document.getElementById('file-input');
  const btnClearFile = document.getElementById('btn-clear-file');
  const btnDecodeFile = document.getElementById('btn-decode-file');
  const previewContainer = document.getElementById('file-preview-container');
  const previewImg = document.getElementById('file-preview');
  
  // Drag and drop event listeners
  ['dragenter', 'dragover'].forEach(eventName => {
    dropZone.addEventListener(eventName, (e) => {
      e.preventDefault();
      dropZone.classList.add('dragover');
    }, false);
  });
  
  ['dragleave', 'drop'].forEach(eventName => {
    dropZone.addEventListener(eventName, (e) => {
      e.preventDefault();
      dropZone.classList.remove('dragover');
    }, false);
  });
  
  dropZone.addEventListener('drop', (e) => {
    const dt = e.dataTransfer;
    const files = dt.files;
    if (files.length > 0) {
      fileInput.files = files;
      handleFileSelected(files[0]);
    }
  }, false);
  
  // Trigger browse
  dropZone.addEventListener('click', (e) => {
    // Avoid double trigger when clicking preview/clear buttons
    if (e.target.closest('#btn-clear-file') || e.target.closest('#file-preview-container img')) {
      return;
    }
    fileInput.click();
  });
  
  fileInput.addEventListener('change', () => {
    if (fileInput.files.length > 0) {
      handleFileSelected(fileInput.files[0]);
    }
  });
  
  // Clear File
  btnClearFile.addEventListener('click', (e) => {
    e.stopPropagation(); // Stop click from triggering file selector
    fileInput.value = '';
    previewImg.src = '';
    previewContainer.style.display = 'none';
    btnDecodeFile.disabled = true;
    showToast('Image cleared', 'info');
  });
  
  // Manual Decode click
  btnDecodeFile.addEventListener('click', () => {
    if (previewImg.src) {
      decodeStaticImage(previewImg.src, 'File Upload');
    }
  });
}

function handleFileSelected(file) {
  const btnDecodeFile = document.getElementById('btn-decode-file');
  const previewContainer = document.getElementById('file-preview-container');
  const previewImg = document.getElementById('file-preview');
  
  if (!file.type.startsWith('image/')) {
    showToast('Please select a valid image file.', 'error');
    return;
  }
  
  const reader = new FileReader();
  reader.onload = (e) => {
    previewImg.src = e.target.result;
    previewContainer.style.display = 'flex';
    btnDecodeFile.disabled = false;
    
    // Auto-decode immediately for quick usage
    decodeStaticImage(e.target.result, 'File Upload');
  };
  reader.readAsDataURL(file);
}

// ==========================================================================
// Image URL Scan System
// ==========================================================================
function setupUrlScanSystem() {
  const urlInput = document.getElementById('url-input');
  const btnDecodeUrl = document.getElementById('btn-decode-url');
  const btnClearUrl = document.getElementById('btn-clear-url');
  const previewWrapper = document.getElementById('url-preview-wrapper');
  const previewImg = document.getElementById('url-preview');
  
  urlInput.addEventListener('input', () => {
    btnClearUrl.style.display = urlInput.value ? 'flex' : 'none';
  });
  
  btnClearUrl.addEventListener('click', () => {
    urlInput.value = '';
    btnClearUrl.style.display = 'none';
    previewWrapper.style.display = 'none';
    previewImg.src = '';
  });
  
  btnDecodeUrl.addEventListener('click', () => {
    const url = urlInput.value.trim();
    if (!url) {
      showToast('Please enter an image URL.', 'error');
      return;
    }
    
    // Validate URL format roughly
    try {
      new URL(url);
    } catch (_) {
      showToast('Invalid URL format. Include http:// or https://', 'error');
      return;
    }
    
    decodeStaticImage(url, 'Image URL');
  });
}

// ==========================================================================
// Static Image Decoder (File & URL)
// ==========================================================================
function decodeStaticImage(src, sourceName) {
  updateSystemStatus('Decoding Image...', 'orange');
  showToast(`Decoding barcode from ${sourceName}...`, 'info');
  
  const img = new Image();
  // Set crossOrigin flag for external URL CORS bypass, if applicable
  if (sourceName === 'Image URL') {
    img.crossOrigin = 'anonymous';
    // Show loading state in preview
    const previewWrapper = document.getElementById('url-preview-wrapper');
    const previewImg = document.getElementById('url-preview');
    previewImg.src = src;
    previewWrapper.style.display = 'flex';
  }
  
  img.onload = () => {
    codeReader.decodeFromImageElement(img)
      .then(result => {
        playSuccessBeep();
        triggerHaptic();
        handleDecodeSuccess(result, sourceName);
        updateSystemStatus('System Ready', 'green');
      })
      .catch(err => {
        console.error('Decode static image error:', err);
        updateSystemStatus('System Ready', 'green');
        
        let customErrorMsg = 'Failed to decode. No barcode detected.';
        if (sourceName === 'Image URL') {
          customErrorMsg = 'Decode failed. Check image format or CORS headers.';
        }
        
        showToast(customErrorMsg, 'error');
        
        // Show status badge as failed
        const statusBadge = document.getElementById('result-status-badge');
        statusBadge.className = 'badge badge-success'; // Reset class
        statusBadge.classList.add('badge-pending'); // Orange alert style
        statusBadge.style.backgroundColor = 'rgba(239, 68, 68, 0.1)';
        statusBadge.style.color = 'var(--danger)';
        statusBadge.style.border = '1px solid rgba(239, 68, 68, 0.2)';
        statusBadge.textContent = 'Decode Failed';
      });
  };
  
  img.onerror = () => {
    updateSystemStatus('System Ready', 'green');
    let errorMsg = 'Failed to load image.';
    if (sourceName === 'Image URL') {
      errorMsg = 'Failed to load URL. The server may have blocked the request (CORS) or the URL is invalid. Try uploading the image instead.';
    }
    showToast(errorMsg, 'error');
  };
  
  img.src = src;
}

// ==========================================================================
// Decode Success Handler & Presentation
// ==========================================================================
function handleDecodeSuccess(result, source) {
  showToast(`Successfully decoded barcode via ${source}!`, 'success');
  
  // 1. Show Details View & Hide Placeholder
  document.getElementById('result-placeholder-view').classList.add('d-none');
  document.getElementById('result-details-view').classList.remove('d-none');
  
  // 2. Set Status Badge
  const statusBadge = document.getElementById('result-status-badge');
  statusBadge.className = 'badge badge-success';
  statusBadge.style.backgroundColor = ''; // Reset inline modifications
  statusBadge.style.color = '';
  statusBadge.style.border = '';
  statusBadge.textContent = 'Barcode Decoded';
  
  // 3. Populate Basic info
  const formatName = getFormatName(result.format);
  const textContent = result.text;
  const parsedType = detectParsedType(textContent);
  
  document.getElementById('res-format').textContent = formatName;
  document.getElementById('res-type').textContent = parsedType;
  
  // Set Text Content
  const textContainer = document.getElementById('res-text');
  if (parsedType === 'URL') {
    textContainer.innerHTML = `<a href="${escapeHtml(textContent)}" target="_blank" class="accent-text" style="text-decoration: underline; word-break: break-all;">${escapeHtml(textContent)}</a>`;
  } else {
    textContainer.textContent = textContent;
  }
  
  // 4. Hex Dump raw bytes
  const rawBytes = result.rawBytes;
  const hexContainer = document.getElementById('res-hex');
  if (rawBytes && rawBytes.length > 0) {
    hexContainer.innerHTML = formatHexDump(rawBytes);
  } else {
    hexContainer.textContent = 'No raw bytes available for this format.';
  }
  
  // 5. Metadata Table
  const metadataBody = document.getElementById('res-metadata-body');
  metadataBody.innerHTML = '';
  
  // Add source as dynamic metadata
  addMetadataRow(metadataBody, 'Scan Source', source);
  addMetadataRow(metadataBody, 'Timestamp', new Date().toLocaleTimeString());
  
  const metadata = result.getResultMetadata();
  let hasLibraryMetadata = false;
  
  if (metadata) {
    if (typeof metadata.forEach === 'function') {
      metadata.forEach((val, key) => {
        hasLibraryMetadata = true;
        const keyName = METADATA_TYPE_MAP[key] || `Metadata type ${key}`;
        // Byte segments can be arrays, format them nicely
        const formattedVal = formatMetadataVal(val);
        addMetadataRow(metadataBody, keyName, formattedVal);
      });
    } else {
      for (const [key, val] of Object.entries(metadata)) {
        hasLibraryMetadata = true;
        const keyName = METADATA_TYPE_MAP[key] || `Metadata key: ${key}`;
        addMetadataRow(metadataBody, keyName, formatMetadataVal(val));
      }
    }
  }
  
  if (!hasLibraryMetadata) {
    // Add empty placeholder row if no native metadata
    const tr = document.createElement('tr');
    tr.innerHTML = `<td colspan="2" style="text-align: center; color: var(--text-muted); font-style: italic;">No additional format metadata found</td>`;
    metadataBody.appendChild(tr);
  }
  
  // 6. Push to Scan History
  addToHistory({
    text: textContent,
    format: formatName,
    type: parsedType,
    rawBytes: rawBytes ? Array.from(rawBytes) : null,
    metadataObj: metadata ? mapToObject(metadata) : null,
    timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
  });
}

function addMetadataRow(body, property, value) {
  const tr = document.createElement('tr');
  tr.innerHTML = `
    <td>${escapeHtml(property)}</td>
    <td>${escapeHtml(value)}</td>
  `;
  body.appendChild(tr);
}

function formatMetadataVal(val) {
  if (val instanceof Uint8Array || Array.isArray(val)) {
    // Show preview size or join values
    if (val.length > 30) {
      return `Binary Data (${val.length} bytes)`;
    }
    return `[${Array.from(val).map(b => b.toString(16).padStart(2, '0').toUpperCase()).join(', ')}]`;
  }
  if (typeof val === 'object') {
    return JSON.stringify(val);
  }
  return String(val);
}

// Convert Map to basic object for storage
function mapToObject(map) {
  if (!(map instanceof Map)) return map;
  const obj = {};
  map.forEach((value, key) => {
    obj[key] = value;
  });
  return obj;
}

// ==========================================================================
// Parsing & Formatting Utilities
// ==========================================================================
function getFormatName(format) {
  if (typeof format === 'number') {
    return BARCODE_FORMAT_MAP[format] || `UNKNOWN_FORMAT (${format})`;
  }
  return String(format);
}

function detectParsedType(text) {
  if (!text) return 'TEXT';
  const trimmed = text.trim();
  
  // Regex validations
  if (/^(https?|ftp|file):\/\/\S+/i.test(trimmed)) return 'URL';
  if (/^mailto:\S+/i.test(trimmed) || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) return 'EMAIL_ADDRESS';
  if (/^tel:\+?[0-9]+/i.test(trimmed)) return 'PHONE';
  if (/^sms:\+?[0-9]+/i.test(trimmed)) return 'SMS';
  if (/^geo:-?[0-9]+(\.[0-9]+)?, -?[0-9]+(\.[0-9]+)?/i.test(trimmed)) return 'GEO_COORDINATES';
  if (/^wifi:/i.test(trimmed)) return 'WIFI_CONFIG';
  if (/^[0-9]{8}$|^[0-9]{12}$|^[0-9]{13}$/.test(trimmed)) return 'PRODUCT_ID'; // UPC/EAN standard formats
  
  return 'TEXT';
}

function formatHexDump(bytes) {
  let result = '';
  const bytesPerRow = 8;
  
  for (let i = 0; i < bytes.length; i += bytesPerRow) {
    // Address Offset
    const offset = i.toString(16).padStart(4, '0').toUpperCase();
    result += `<span style="color: var(--text-muted); font-weight: 500;">${offset}</span>  `;
    
    // Hex Codes
    let hexParts = [];
    let asciiParts = '';
    
    for (let j = 0; j < bytesPerRow; j++) {
      if (i + j < bytes.length) {
        const byte = bytes[i + j];
        hexParts.push(byte.toString(16).padStart(2, '0').toUpperCase());
        
        // Printable ASCII check
        if (byte >= 32 && byte <= 126) {
          asciiParts += String.fromCharCode(byte);
        } else {
          asciiParts += '.';
        }
      } else {
        hexParts.push('&nbsp;&nbsp;');
        asciiParts += ' ';
      }
    }
    
    // Hex values styling (cyan)
    result += `<span style="color: var(--secondary); font-weight: 600;">${hexParts.join(' ')}</span>  `;
    
    // ASCII values styling (green)
    const escapedAscii = escapeHtml(asciiParts);
    result += `|<span style="color: var(--success); font-weight: 500;">${escapedAscii}</span>|\n`;
  }
  
  return result;
}

function escapeHtml(str) {
  if (typeof str !== 'string') return String(str);
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

// ==========================================================================
// Copy to Clipboard & UI Action Helpers
// ==========================================================================
function setupResultViewHelpers() {
  const btnCopyText = document.getElementById('btn-copy-text');
  const btnCopyHex = document.getElementById('btn-copy-hex');
  
  btnCopyText.addEventListener('click', () => {
    const textDiv = document.getElementById('res-text');
    // If it has a link, grab raw text content
    const textToCopy = textDiv.textContent || textDiv.innerText;
    copyStringToClipboard(textToCopy, 'Decoded text copied to clipboard!');
  });
  
  btnCopyHex.addEventListener('click', () => {
    const hexDiv = document.getElementById('res-hex');
    // We want the text without HTML tags
    const textToCopy = hexDiv.textContent || hexDiv.innerText;
    copyStringToClipboard(textToCopy, 'Hex dump copied to clipboard!');
  });
}

function copyStringToClipboard(str, successMessage) {
  if (!navigator.clipboard) {
    // Fallback
    const textarea = document.createElement('textarea');
    textarea.value = str;
    textarea.style.position = 'fixed';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    try {
      document.execCommand('copy');
      showToast(successMessage, 'success');
    } catch (err) {
      showToast('Failed to copy text.', 'error');
    }
    document.body.removeChild(textarea);
    return;
  }
  
  navigator.clipboard.writeText(str)
    .then(() => {
      showToast(successMessage, 'success');
    })
    .catch(err => {
      showToast('Copy action failed.', 'error');
    });
}

// ==========================================================================
// Scan History Storage & Management
// ==========================================================================
function loadHistory() {
  try {
    const saved = localStorage.getItem('zxing_history');
    if (saved) {
      scanHistory = JSON.parse(saved);
      // Validate structure
      if (!Array.isArray(scanHistory)) {
        scanHistory = [];
      }
    }
  } catch (e) {
    scanHistory = [];
  }
  renderHistory();
}

function saveHistory() {
  try {
    localStorage.setItem('zxing_history', JSON.stringify(scanHistory));
  } catch (e) {
    console.error('History saving failed:', e);
  }
}

function addToHistory(item) {
  // Check if duplicate of the most recent item to avoid redundancy
  if (scanHistory.length > 0 && scanHistory[0].text === item.text && scanHistory[0].format === item.format) {
    // Just update timestamp
    scanHistory[0].timestamp = item.timestamp;
  } else {
    // Add to top of list
    scanHistory.unshift(item);
    // Keep max 20 items
    if (scanHistory.length > 20) {
      scanHistory.pop();
    }
  }
  saveHistory();
  renderHistory();
}

function renderHistory() {
  const historyList = document.getElementById('history-list');
  const btnClearHistory = document.getElementById('btn-clear-history');
  historyList.innerHTML = '';
  
  if (scanHistory.length === 0) {
    historyList.innerHTML = '<li class="history-empty">No scanned items yet</li>';
    btnClearHistory.style.display = 'none';
    return;
  }
  
  btnClearHistory.style.display = 'inline-block';
  
  scanHistory.forEach((item, index) => {
    const li = document.createElement('li');
    li.className = 'history-item';
    
    // Setup item element layout
    li.innerHTML = `
      <div class="history-details">
        <div class="history-title-row">
          <span class="history-format">${escapeHtml(item.format)}</span>
          <span class="history-time">${escapeHtml(item.timestamp)}</span>
        </div>
        <div class="history-text">${escapeHtml(item.text)}</div>
      </div>
      <button class="btn-history-delete" title="Delete scan" data-index="${index}">
        <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg>
      </button>
    `;
    
    // Click item to load details
    li.addEventListener('click', (e) => {
      // Don't load details if deleting
      if (e.target.closest('.btn-history-delete')) {
        return;
      }
      loadItemToResultPanel(item);
    });
    
    // Click delete button
    const btnDelete = li.querySelector('.btn-history-delete');
    btnDelete.addEventListener('click', (e) => {
      e.stopPropagation();
      deleteHistoryItem(index);
    });
    
    historyList.appendChild(li);
  });
}

function loadItemToResultPanel(item) {
  // Show Details View & Hide Placeholder
  document.getElementById('result-placeholder-view').classList.add('d-none');
  document.getElementById('result-details-view').classList.remove('d-none');
  
  // Set Status Badge
  const statusBadge = document.getElementById('result-status-badge');
  statusBadge.className = 'badge badge-success';
  statusBadge.style.backgroundColor = '';
  statusBadge.style.color = '';
  statusBadge.style.border = '';
  statusBadge.textContent = 'History Item Loaded';
  
  // Populate elements
  document.getElementById('res-format').textContent = item.format;
  document.getElementById('res-type').textContent = item.type;
  
  const textContainer = document.getElementById('res-text');
  if (item.type === 'URL') {
    textContainer.innerHTML = `<a href="${escapeHtml(item.text)}" target="_blank" class="accent-text" style="text-decoration: underline; word-break: break-all;">${escapeHtml(item.text)}</a>`;
  } else {
    textContainer.textContent = item.text;
  }
  
  const hexContainer = document.getElementById('res-hex');
  if (item.rawBytes && item.rawBytes.length > 0) {
    hexContainer.innerHTML = formatHexDump(new Uint8Array(item.rawBytes));
  } else {
    hexContainer.textContent = 'No raw bytes available for this format.';
  }
  
  // Populate metadata
  const metadataBody = document.getElementById('res-metadata-body');
  metadataBody.innerHTML = '';
  
  addMetadataRow(metadataBody, 'Scan Source', 'Loaded from History');
  addMetadataRow(metadataBody, 'Original Scan Time', item.timestamp);
  
  if (item.metadataObj) {
    for (const [key, val] of Object.entries(item.metadataObj)) {
      const keyName = METADATA_TYPE_MAP[key] || `Metadata key: ${key}`;
      addMetadataRow(metadataBody, keyName, formatMetadataVal(val));
    }
  } else {
    const tr = document.createElement('tr');
    tr.innerHTML = `<td colspan="2" style="text-align: center; color: var(--text-muted); font-style: italic;">No metadata saved with this scan</td>`;
    metadataBody.appendChild(tr);
  }
  
  showToast('Loaded details from history', 'info');
}

function deleteHistoryItem(index) {
  scanHistory.splice(index, 1);
  saveHistory();
  renderHistory();
  showToast('Scan deleted from history', 'info');
}

// Clear History Button
document.getElementById('btn-clear-history').addEventListener('click', () => {
  scanHistory = [];
  saveHistory();
  renderHistory();
  showToast('Scan history cleared', 'info');
});

// ==========================================================================
// UX Feedback System (Sounds, Tones & Toast System)
// ==========================================================================
function playSuccessBeep() {
  try {
    const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const oscillator = audioCtx.createOscillator();
    const gainNode = audioCtx.createGain();
    
    oscillator.type = 'sine';
    // Barcode scanner sounds are typically a clean 1.2 kHz - 1.5 kHz tone
    oscillator.frequency.setValueAtTime(1400, audioCtx.currentTime); 
    
    gainNode.gain.setValueAtTime(0, audioCtx.currentTime);
    gainNode.gain.linearRampToValueAtTime(0.2, audioCtx.currentTime + 0.01);
    gainNode.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + 0.15); // sharp beep (150ms)
    
    oscillator.connect(gainNode);
    gainNode.connect(audioCtx.destination);
    
    oscillator.start();
    oscillator.stop(audioCtx.currentTime + 0.15);
  } catch (err) {
    console.debug('Dynamic beep failed. Browsers block Web Audio until user interaction.', err);
  }
}

function triggerHaptic() {
  try {
    if (navigator.vibrate) {
      navigator.vibrate(80);
    }
  } catch (e) {
    // Ignore vibration failures (unsupported devices)
  }
}

function logToConsole(message, level = 'info') {
  const consoleEl = document.getElementById('log-console');
  if (!consoleEl) return;
  const entry = document.createElement('div');
  entry.className = `log-entry ${level}`;
  const time = new Date().toISOString().split('T')[1].split('.')[0];
  entry.innerHTML = `<span class="timestamp">[${time}]</span><span class="message">${escapeHtml(message)}</span>`;
  consoleEl.appendChild(entry);
  consoleEl.scrollTop = consoleEl.scrollHeight;
}

// Override console methods
const originalLog = console.log;
const originalWarn = console.warn;
const originalError = console.error;
const originalDebug = console.debug;

console.log = function(...args) {
  logToConsole(args.map(a => typeof a === 'object' ? JSON.stringify(a) : String(a)).join(' '), 'info');
  originalLog.apply(console, args);
};
console.warn = function(...args) {
  logToConsole(args.map(a => typeof a === 'object' ? JSON.stringify(a) : String(a)).join(' '), 'warn');
  originalWarn.apply(console, args);
};
console.error = function(...args) {
  logToConsole(args.map(a => typeof a === 'object' ? JSON.stringify(a) : String(a)).join(' '), 'error');
  originalError.apply(console, args);
};
console.debug = function(...args) {
  logToConsole(args.map(a => typeof a === 'object' ? JSON.stringify(a) : String(a)).join(' '), 'info');
  originalDebug.apply(console, args);
};

function showToast(message, type = 'info') {
  logToConsole(message, type);
}

function updateSystemStatus(text, statusColor) {
  const statusDot = document.querySelector('.status-dot');
  const statusText = document.querySelector('.status-text');
  
  statusDot.className = 'status-dot';
  statusDot.classList.add(statusColor);
  statusText.textContent = text;
}
