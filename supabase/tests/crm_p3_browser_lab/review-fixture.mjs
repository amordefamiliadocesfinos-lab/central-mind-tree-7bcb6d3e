import {mountDocumentReview} from './review-panel.mjs';
import {scannedPdf,image} from './fixture.mjs';
let panel,token='';
window.syntheticPdf=async()=>Array.from(await scannedPdf());
window.syntheticImage=async(mime)=>Array.from(await image(mime));
window.openReview=(config,ctx,jwt)=>{panel?.destroy();token=jwt;panel=mountDocumentReview(document.getElementById('review'),config,ctx,()=>token)};
window.switchReview=ctx=>panel.setContext(ctx);
window.closeReview=()=>{panel?.destroy();token=''};
window.reviewReady=true;
