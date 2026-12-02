// Candidate package entry, not served by the active app.
import './ocr/tesseract.min.js';
import {mountDocumentReview} from './review-panel.mjs';
export function mountPilotDocumentReview(root,ctx,transport,onEvidenceChange){
 if(!globalThis.Tesseract||typeof transport?.request!=='function')throw Error('OCR local indisponível');
 return mountDocumentReview(root,{pilotOnly:true,enabled:true},ctx,()=>null,transport,onEvidenceChange);
}

// Explicit historical mode: local correlation, not a private asset or a fallback.
export function mountHistoricalDocumentReview(root,ctx,transport,onEvidenceChange){
 if(!globalThis.Tesseract||typeof transport?.request!=='function'||ctx?.assetId!==ctx?.messageId)throw Error('Leitura histórica indisponível');
 return mountDocumentReview(root,{pilotOnly:true,enabled:true,historical:true},ctx,()=>null,transport,onEvidenceChange);
}
