import * as pdfjsLib from '/pdfjs/6.5.438/pdf.min.mjs';
pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdfjs/6.5.438/pdf.worker.min.mjs';
window.__lawaihPdfJs = pdfjsLib;
window.dispatchEvent(new CustomEvent('lawaih-pdfjs-ready'));
