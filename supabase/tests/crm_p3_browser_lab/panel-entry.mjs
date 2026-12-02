// Candidate package entry, not served by the active app.
import './ocr/tesseract.min.js';
import {mountDocumentReview} from './review-panel.mjs';
export function mountPilotDocumentReview(root,ctx,transport,onEvidenceChange){
 if(!globalThis.Tesseract||typeof transport?.request!=='function')throw Error('OCR local indisponível');
 return mountDocumentReview(root,{pilotOnly:true,enabled:true},ctx,()=>null,transport,onEvidenceChange);
}
