/* Automatic, browser-local student portrait preprocessing. */
(function(){
  const E={
    segmenterPromise:null,
    faceLandmarkerPromise:null,
    lastReport:null,
    async getSegmenter(){
      if(!this.segmenterPromise){
        this.segmenterPromise=(async()=>{
          const vision=await import("https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.22/vision_bundle.mjs");
          const fileset=await vision.FilesetResolver.forVisionTasks("https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.22/wasm");
          return vision.ImageSegmenter.createFromOptions(fileset,{
            baseOptions:{modelAssetPath:"https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite"},
            runningMode:"IMAGE",
            outputCategoryMask:true,
            outputConfidenceMasks:true
          });
        })().catch(error=>{this.segmenterPromise=null;throw error;});
      }
      return this.segmenterPromise;
    },
    async getFaceLandmarker(){
      if(!this.faceLandmarkerPromise){
        this.faceLandmarkerPromise=(async()=>{
          const vision=await import("https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.22/vision_bundle.mjs");
          const fileset=await vision.FilesetResolver.forVisionTasks("https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.22/wasm");
          return vision.FaceLandmarker.createFromOptions(fileset,{
            baseOptions:{modelAssetPath:"https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task"},
            runningMode:"IMAGE",numFaces:1,outputFaceBlendshapes:false,outputFacialTransformationMatrixes:false
          });
        })().catch(error=>{this.faceLandmarkerPromise=null;throw error;});
      }
      return this.faceLandmarkerPromise;
    },
    async makeFaceMask(image,w,h){
      try{
        const landmarker=await this.getFaceLandmarker();
        const landmarks=landmarker.detect(image)?.faceLandmarks?.[0];
        if(!landmarks||landmarks.length<400)return null;
        const oval=[10,338,297,332,284,251,389,356,454,323,361,288,397,365,379,378,400,377,152,148,176,149,150,136,172,58,132,93,234,127,162,21,54,103,67,109];
        const canvas=document.createElement("canvas");canvas.width=w;canvas.height=h;
        const ctx=canvas.getContext("2d",{willReadFrequently:true});
        ctx.beginPath();
        oval.forEach((index,i)=>{const point=landmarks[index],x=point.x*w,y=point.y*h;if(i===0)ctx.moveTo(x,y);else ctx.lineTo(x,y);});
        ctx.closePath();ctx.filter="blur("+Math.max(5,Math.round(Math.min(w,h)*.018))+"px)";
        ctx.fillStyle="#fff";ctx.fill();ctx.filter="none";
        const pixels=ctx.getImageData(0,0,w,h).data,mask=new Float32Array(w*h);
        for(let p=0;p<mask.length;p++)mask[p]=pixels[p*4+3]/255;
        return mask;
      }catch(error){console.warn("AI face-aware lighting unavailable; using subject-wide automatic lighting.",error);return null;}
    },
    applyManualStrokes(mask,w,h,strokes){
      if(!Array.isArray(strokes)||!strokes.length)return mask;
      const side=Math.min(w,h),clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
      for(const stroke of strokes){
        const cx=clamp(Number(stroke.x)||0,0,1)*w,cy=clamp(Number(stroke.y)||0,0,1)*h;
        const radius=clamp(Number(stroke.radius)||.035,.005,.15)*side;
        const x0=Math.max(0,Math.floor(cx-radius)),x1=Math.min(w-1,Math.ceil(cx+radius));
        const y0=Math.max(0,Math.floor(cy-radius)),y1=Math.min(h-1,Math.ceil(cy+radius));
        const restore=stroke.mode!=="remove";
        for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
          const distance=Math.hypot(x-cx,y-cy);
          if(distance>radius)continue;
          const amount=clamp((radius-distance)/(radius*.22),0,1);
          const p=y*w+x;
          mask[p]=restore?mask[p]*(1-amount):mask[p]+(1-mask[p])*amount;
        }
      }
      return mask;
    },
    async makeBackgroundMask(image,w,h,fallbackData,manualStrokes){
      let output;
      try{
        const segmenter=await this.getSegmenter();
        const result=segmenter.segment(image);
        const mask=result?.categoryMask,confidence=result?.confidenceMasks?.[1];
        const soft=confidence?.getAsFloat32Array?.();
        const values=soft||mask?.getAsUint8Array?.();
        const mw=soft?confidence.width:mask?.width,mh=soft?confidence.height:mask?.height;
        if(!values||!mw||!mh||values.length<mw*mh)output=this.mask(fallbackData,w,h);
        else{
          output=new Float32Array(w*h);
          let coverage=0;
          for(let y=0;y<h;y++){
            const sy=(y/(h-1||1))*(mh-1),y0=Math.floor(sy),y1=Math.min(mh-1,y0+1),fy=sy-y0;
            for(let x=0;x<w;x++){
              const sx=(x/(w-1||1))*(mw-1),x0=Math.floor(sx),x1=Math.min(mw-1,x0+1),fx=sx-x0;
              const person=(values[y0*mw+x0]*(1-fx)+values[y0*mw+x1]*fx)*(1-fy)+(values[y1*mw+x0]*(1-fx)+values[y1*mw+x1]*fx)*fy;
              const probability=soft?Math.max(0,Math.min(1,person)):(person>=1?1:0);
              const softness=Math.max(.35,Math.min(1.6,Number(this.edgeSoftness)||1));
              const t=Math.max(0,Math.min(1,(probability-.5)/(.32/softness)+.5)),alpha=t*t*(3-2*t);
              output[y*w+x]=1-alpha;coverage+=alpha;
            }
          }
          coverage/=w*h;
          if(coverage<.02||coverage>.995)output=this.mask(fallbackData,w,h);
        }
      }catch(error){
        console.warn("AI portrait segmentation unavailable; using colour-based fallback.",error);
        output=this.mask(fallbackData,w,h);
      }
      return this.applyManualStrokes(output,w,h,manualStrokes);
    },
    async process(src,opt={}){
      this.edgeSoftness=Math.max(.35,Math.min(1.6,Number(opt.edgeSoftness)||1));
      const im=await new Promise((ok,no)=>{const i=new Image();i.onload=()=>ok(i);i.onerror=no;i.src=src;});
      // Preview and export can request different resolutions to avoid doing
      // full print-quality pixel work every time a slider moves.
      const max=Math.max(480,Math.min(2400,Number(opt.maxSide)||2400));
      const scale=Math.min(1,max/Math.max(im.naturalWidth||im.width,im.naturalHeight||im.height));
      const w=Math.max(1,Math.round((im.naturalWidth||im.width)*scale)),h=Math.max(1,Math.round((im.naturalHeight||im.height)*scale));
      const c=document.createElement("canvas");c.width=w;c.height=h;
      const ctx=c.getContext("2d",{willReadFrequently:true});ctx.drawImage(im,0,0,w,h);
      const srcData=ctx.getImageData(0,0,w,h),mask=await this.makeBackgroundMask(im,w,h,srcData.data,opt.manualStrokes),faceMask=await this.makeFaceMask(im,w,h);
      const stats=this.stats(srcData.data,w,h,mask,faceMask);
      const auto=opt.auto===false ? {exposure:0,shadows:0,deepShadows:0,gamma:1,complexionLift:0,faceLift:0,highlights:0,contrast:1,saturation:1,temperature:0,sharpness:0} : this.calculate(stats,String(opt.strength||"natural").toLowerCase());
      const m=opt.manual||{};
      const n=(v,d=0)=>Number.isFinite(Number(v))?Number(v):d;
      const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
      const v={
        exposure:auto.exposure+(n(m.exposure)/100)*.45+(n(m.brightness)/100)*.55,
        shadows:auto.shadows+(n(m.shadows)/100)*.45,
        deepShadows:auto.deepShadows,
        highlights:auto.highlights-(n(m.highlights)/100)*.45,
        gamma:auto.gamma,
        complexionLift:auto.complexionLift,
        faceLight:auto.faceLift+(n(m.faceLighting)/100)*.10,
        contrast:auto.contrast*(1+n(m.contrast)/150),
        saturation:auto.saturation*(1+n(m.saturation)/150),
        temperature:auto.temperature+(n(m.temperature)/100)*18,
        sharpness:clamp(auto.sharpness+(n(m.sharpness)/100)*.25,0,.18)
      };
      const out=new Uint8ClampedArray(srcData.data);
      let transparentOutput = false;
      for(let p=0;p<w*h;p++){
        const i=p*4,fg=1-mask[p];
        let r=srcData.data[i],g=srcData.data[i+1],b=srcData.data[i+2];
        const lum=(.2126*r+.7152*g+.0722*b)/255;
        const shadow=Math.max(0,(.68-lum)/.68);
        const deepShadow=Math.max(0,(.42-lum)/.42);
        const highlight=Math.max(0,(lum-.72)/.28);
        const centerX=(p%w)/(w-1||1), centerY=Math.floor(p/w)/(h-1||1);
        const faceLift=(v.faceLight||0)*(faceMask?.[p]||0)*Math.max(0,(.78-lum)/.78);
        const complexionLift=(v.complexionLift||0)*Math.max(0,(.68-lum)/.68);
        const printLift=(v.exposure+shadow*v.shadows+deepShadow*v.deepShadows+complexionLift+faceLift-highlight*v.highlights)*fg;
        r+=255*printLift;g+=255*printLift;b+=255*printLift;
        if(fg>.5){
          r=255*Math.pow(Math.max(0,r/255),v.gamma);
          g=255*Math.pow(Math.max(0,g/255),v.gamma);
          b=255*Math.pow(Math.max(0,b/255),v.gamma);
        }
        r=((r/255-.5)*v.contrast+.5)*255;
        g=((g/255-.5)*v.contrast+.5)*255;
        b=((b/255-.5)*v.contrast+.5)*255;
        const avg=(r+g+b)/3,sat=v.saturation;
        r=avg+(r-avg)*sat;g=avg+(g-avg)*sat;b=avg+(b-avg)*sat;
        const temp=v.temperature*fg;r+=temp;b-=temp;
        if(opt.whiteBackground===true){
          const a=mask[p];const mode=String(opt.backgroundMode||'pure').toLowerCase(),bg=mode==='soft'?[248,249,251]:mode==='warm'?[250,248,244]:[255,255,255];
          r=r*(1-a)+bg[0]*a;g=g*(1-a)+bg[1]*a;b=b*(1-a)+bg[2]*a;
        }
        out[i]=clamp(r,0,255);out[i+1]=clamp(g,0,255);out[i+2]=clamp(b,0,255);
        // White-background mode should flatten transparent source pixels onto
        // the estimated background; otherwise preserve source alpha and opacity.
        const baseAlpha = opt.whiteBackground === true ? 255 : srcData.data[i+3];
        out[i+3]=clamp(baseAlpha*(n(m.opacity,100)/100),0,255);
        if(out[i+3] < 255) transparentOutput = true;
      }
      ctx.putImageData(new ImageData(out,w,h),0,0);
      // The combined sharpness value already accounts for auto/manual mode.
      // Do not gate this on unrelated manual defaults such as opacity:100.
      if(v.sharpness>0) this.sharpen(ctx,w,h,v.sharpness,mask);
      const cropScale=clamp(n(m.cropScale,100)/100,1,1.8);
      const posX=clamp(n(m.positionX,0),-35,35)/100;
      const posY=clamp(n(m.positionY,0),-35,35)/100;
      if(cropScale!==1||posX!==0||posY!==0) this.reframe(c,w,h,cropScale,posX,posY);
      // JPEG discards alpha. Use PNG whenever source transparency or manual
      // opacity requires it; keep compact JPEG output for fully opaque photos.
      const jpegQuality = Number.isFinite(Number(opt.jpegQuality))
        ? clamp(Number(opt.jpegQuality), 0.5, 0.95)
        : (max <= 1000 ? 0.78 : 0.9);
      let processedUrl = c.toDataURL(transparentOutput ? "image/png" : "image/jpeg", jpegQuality);
      const upscaleReport = { requested: opt.aiUpscale === true, applied: false, reason: null };
      if (upscaleReport.requested) {
        if (transparentOutput) {
          upscaleReport.reason = "AI upscaling is skipped for transparent output to preserve alpha.";
        } else if (typeof window.JoesStudentAIUpscaler?.process === "function") {
          const restored = await window.JoesStudentAIUpscaler.process(processedUrl);
          if (restored && restored.skipped !== true && restored.image) {
            processedUrl = restored.image;
            upscaleReport.applied = true;
          } else {
            upscaleReport.reason = restored?.reason || restored?.error || "The AI model could not complete; standard enhancement was kept.";
          }
        } else {
          upscaleReport.reason = "The AI upscaler is not available; standard enhancement was kept.";
        }
      }
      this.lastReport=this.qualityReport(out,w,h,mask,opt.whiteBackground===true,faceMask);
      this.lastReport.sourceWidth = Number(im.naturalWidth || im.width);
      this.lastReport.sourceHeight = Number(im.naturalHeight || im.height);
      const sourceWidth = this.lastReport.sourceWidth, sourceHeight = this.lastReport.sourceHeight;
      if (Math.min(sourceWidth, sourceHeight) < 300 || Math.max(sourceWidth, sourceHeight) < 400) {
        this.lastReport.warnings.push("Very low source resolution; replace this portrait before printing.");
      } else if (Math.min(sourceWidth, sourceHeight) < 450 || Math.max(sourceWidth, sourceHeight) < 600) {
        this.lastReport.warnings.push("Source resolution is limited; use a sharper, larger portrait for best print quality.");
      }
      this.lastReport.upscale = upscaleReport;
      return processedUrl;
    },
    qualityReport(pixels,w,h,mask,whiteBackground,faceMask){
      let bgN=0,bgSum=0,bgMin=255,bgMax=0,subjectN=0,lumSum=0,lum2=0,edgeN=0,edgeWhite=0,faceN=0,faceSum=0;
      const stride=Math.max(1,Math.floor(Math.sqrt(w*h/18000)));
      for(let y=0;y<h;y+=stride)for(let x=0;x<w;x+=stride){
        const p=y*w+x,i=p*4,lum=.2126*pixels[i]+.7152*pixels[i+1]+.0722*pixels[i+2];
        if(mask[p]>.55){
          bgN++;bgSum+=lum;bgMin=Math.min(bgMin,lum);bgMax=Math.max(bgMax,lum);
          const boundary=(x>0&&mask[p-1]<=.55)||(x<w-1&&mask[p+1]<=.55)||(y>0&&mask[p-w]<=.55)||(y<h-1&&mask[p+w]<=.55);
          if(boundary){edgeN++;if(lum>=248)edgeWhite++;}
        }else{
          subjectN++;lumSum+=lum;lum2+=lum*lum;
          if(faceMask&&faceMask[p]>.35){faceN++;faceSum+=lum;}
        }
      }
      const bgMean=bgN?bgSum/bgN:255,subjectMean=subjectN?lumSum/subjectN:0,variance=subjectN?Math.max(0,lum2/subjectN-subjectMean*subjectMean):0,faceMean=faceN?faceSum/faceN:0;
      const warnings=[];
      if(!whiteBackground)warnings.push("Background replacement is disabled.");
      if(!faceMask)warnings.push("Face not detected; automatic face-specific lighting was skipped.");
      if(bgN/(bgN+subjectN||1)<.08)warnings.push("Little background was segmented; inspect hair and shoulder edges.");
      if(edgeN&&edgeWhite/edgeN<.82)warnings.push("Some background boundary pixels are not near-white; inspect fine hair and glasses.");
      if(faceN&&faceMean<105)warnings.push("Face remains dark; check the original exposure before printing.");
      if(subjectMean<75)warnings.push("Subject may be underexposed.");
      if(subjectMean>218)warnings.push("Subject highlights may be overexposed.");
      if(variance<90)warnings.push("Low image detail or blur may be present.");
      return {width:w,height:h,backgroundCoverage:bgN/(bgN+subjectN||1),backgroundMean:Math.round(bgMean),backgroundRange:bgN?Math.round(bgMax-bgMin):0,edgeWhiteRatio:edgeN?edgeWhite/edgeN:1,subjectMean:Math.round(subjectMean),faceMean:faceN?Math.round(faceMean):null,faceDetected:!!faceMask,detailVariance:Math.round(variance),warnings};
    },
    calculate(s,mode){
      const natural=mode==="natural",strong=mode==="strong";
      const target=.49,gap=target-s.mean;
      const strength=natural?.72:strong?1.08:1;
      // Lift underexposed portraits, recover bright highlights, and avoid
      // globally overexposing already-bright faces.
      const exposure=Math.max(-.035,Math.min(.19,gap*.48+(s.darkFraction-.18)*.075))*strength;
      const shadows=Math.max(0,Math.min(.24,(s.shadowMean<.42?.13:.045)+(s.darkFraction-.18)*.15))*strength;
      const gamma=s.mean<.28?0.82:s.mean<.38?0.88:s.mean<.46?0.94:s.mean>.78?1.035:1;
      return {
        exposure,
        shadows,
        deepShadows:Math.max(0,Math.min(.10,(.30-s.mean)*.22))*strength,
        gamma,
        complexionLift:s.mean<.48?.018*strength:0,
        faceLift:s.faceMean>0&&s.faceMean<.54?Math.min(.12,(.54-s.faceMean)*.30)*strength:0,
        highlights:Math.max(.025,Math.min(.13,s.highlightFraction*.20+.025))*strength,
        contrast:Math.max(.98,Math.min(1.075,1+(target-s.mean)*.13+(s.std<.15?.025:0)))*(natural?.96:strong?1.035:1),
        saturation:Math.max(.97,Math.min(1.075,1+(s.saturation<.24?.045:.012)))*(natural?.94:strong?1.035:1),
        temperature:0,
        sharpness:Math.max(.035,Math.min(.15,.055+(s.std<.14?.045:0)))
      };
    },
    stats(data,w,h,mask,faceMask){
      let n=0,sum=0,sum2=0,dark=0,high=0,shadowSum=0,sat=0,warm=0,cool=0,faceN=0,faceSum=0;
      for(let p=0;p<w*h;p++){const i=p*4,fg=1-mask[p];if(fg<.35)continue;const r=data[i]/255,g=data[i+1]/255,b=data[i+2]/255,l=.2126*r+.7152*g+.0722*b;n++;sum+=l;sum2+=l*l;if(faceMask&&faceMask[p]>.35){faceN++;faceSum+=l;}if(l<.28)dark++;if(l>.82)high++;if(l<.46)shadowSum+=l;const max=Math.max(r,g,b),min=Math.min(r,g,b),diff=max-min;sat+=diff>0?diff/(max||.0001):0;warm+=Math.max(0,r-(g+b)/2);cool+=Math.max(0,(g+b)/2-r);} 
      const mean=n?sum/n:.5,std=n?Math.sqrt(Math.max(0,sum2/n-(sum/n)**2)):.15;
      return {mean,std,faceMean:faceN?faceSum/faceN:0,darkFraction:n?dark/n:0,highlightFraction:n?high/n:0,shadowMean:dark?shadowSum/dark:mean,saturation:n?sat/n:.3,warm,cool};
    },
    sharpen(ctx,w,h,amount,mask){
      const src=ctx.getImageData(0,0,w,h),d=src.data,o=new Uint8ClampedArray(d),a=Math.min(.18,amount);
      for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){const p=y*w+x,i=p*4;if(mask[p]>.35)continue;for(let c=0;c<3;c++){const center=d[i+c],avg=(d[i-4+c]+d[i+4+c]+d[i-4*w+c]+d[i+4*w+c]+d[i-4-4*w+c]+d[i+4-4*w+c]+d[i-4+4*w+c]+d[i+4+4*w+c])/8;o[i+c]=Math.max(0,Math.min(255,center+(center-avg)*a));}}
      ctx.putImageData(new ImageData(o,w,h),0,0);
    },
    reframe(canvas,w,h,scale,posX,posY){
      const temp=document.createElement("canvas");temp.width=w;temp.height=h;
      const t=temp.getContext("2d");
      const dw=w*scale,dh=h*scale;
      const maxX=(dw-w)/2,maxY=(dh-h)/2;
      const x=(w-dw)/2+posX*2*maxX,y=(h-dh)/2+posY*2*maxY;
      t.drawImage(canvas,x,y,dw,dh);
      canvas.getContext("2d").clearRect(0,0,w,h);
      canvas.getContext("2d").drawImage(temp,0,0);
    },
    mask(data,W,H){
      const s=Math.max(1,Math.ceil(Math.max(W,H)/180)),w=Math.ceil(W/s),h=Math.ceil(H/s),rgb=new Float32Array(w*h*3),edge=[];
      for(let y=0;y<h;y++)for(let x=0;x<w;x++){const X=Math.min(W-1,x*s+(s>>1)),Y=Math.min(H-1,y*s+(s>>1)),i=(Y*W+X)*4,q=(y*w+x)*3;rgb[q]=data[i];rgb[q+1]=data[i+1];rgb[q+2]=data[i+2];if(x===0||y===0||x===w-1||y===h-1)edge.push([rgb[q],rgb[q+1],rgb[q+2]]);}
      const med=k=>{const a=edge.map(v=>v[k]).sort((a,b)=>a-b);return a[a.length>>1]||0},bg=[med(0),med(1),med(2)],bl=(.2126*bg[0]+.7152*bg[1]+.0722*bg[2])/255,th=bl<.22?42:bl>.72?62:54;
      const seen=new Uint8Array(w*h),m=new Float32Array(w*h),q=new Int32Array(w*h);let head=0,tail=0;
      const add=(x,y)=>{if(x<0||y<0||x>=w||y>=h)return;const n=y*w+x;if(!seen[n]){seen[n]=1;q[tail++]=n;}};
      for(let x=0;x<w;x++){add(x,0);add(x,h-1)}for(let y=1;y<h-1;y++){add(0,y);add(w-1,y)}
      const dist=(n,c)=>{const i=n*3,dr=rgb[i]-c[0],dg=rgb[i+1]-c[1],db=rgb[i+2]-c[2];return Math.sqrt(dr*dr+dg*dg+db*db)};
      while(head<tail){const n=q[head++];if(dist(n,bg)>th)continue;m[n]=1;const x=n%w,y=(n/w)|0,i=n*3,c=[rgb[i],rgb[i+1],rgb[i+2]];for(const z of [[x-1,y],[x+1,y],[x,y-1],[x,y+1]]){const X=z[0],Y=z[1];if(X>=0&&Y>=0&&X<w&&Y<h){const k=Y*w+X;if(!seen[k]&&dist(k,c)<=Math.min(th,48)){seen[k]=1;q[tail++]=k}}}}
      const out=new Float32Array(W*H);
      for(let y=0;y<H;y++){const gy=y/s,y0=Math.min(h-1,gy|0),y1=Math.min(h-1,y0+1),fy=gy-y0;for(let x=0;x<W;x++){const gx=x/s,x0=Math.min(w-1,gx|0),x1=Math.min(w-1,x0+1),fx=gx-x0,a=m[y0*w+x0]*(1-fx)+m[y0*w+x1]*fx,b=m[y1*w+x0]*(1-fx)+m[y1*w+x1]*fx,v=a*(1-fy)+b*fy;out[y*W+x]=v*v*(3-2*v)}}
      return out;
    }
  };
  window.JoesStudentPhotoEnhancer=E;
})();
