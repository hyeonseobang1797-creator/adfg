// All GLSL lives here: Rayleigh/Mie atmosphere, sky dome, and the post-processing passes.

export const GLSL_NOISE = /* glsl */ `
float hash21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float vnoise(vec2 p){
  vec2 i=floor(p), f=fract(p); vec2 u=f*f*(3.0-2.0*f);
  float a=hash21(i), b=hash21(i+vec2(1,0)), c=hash21(i+vec2(0,1)), d=hash21(i+vec2(1,1));
  return mix(mix(a,b,u.x),mix(c,d,u.x),u.y);
}
float fbm(vec2 p){ float s=0.0,a=0.5; for(int i=0;i<5;i++){ s+=a*vnoise(p); p=p*2.03+vec2(17.1,9.2); a*=0.5; } return s; }
float fbm3(vec2 p){ float s=0.0,a=0.5; for(int i=0;i<3;i++){ s+=a*vnoise(p); p=p*2.03+vec2(17.1,9.2); a*=0.5; } return s; }
`;

// Single-scattering Rayleigh + Mie atmosphere (Nishita style). Viewer sits 200 m above sea level.
export const GLSL_ATMOSPHERE = /* glsl */ `
const float PI=3.14159265359;
const float Re=6371000.0, Ra=6471000.0, Hr=8000.0, Hm=1200.0;
const vec3 bRay=vec3(5.8e-6,13.5e-6,33.1e-6);
const float bMie=21e-6;
vec2 raySphere(vec3 o, vec3 d, float r){
  float b=dot(o,d); float c=dot(o,o)-r*r; float h=b*b-c;
  if(h<0.0) return vec2(-1.0); h=sqrt(h); return vec2(-b-h,-b+h);
}
vec3 sunTransmit(vec3 sun){
  vec3 o=vec3(0.0,Re+200.0,0.0);
  vec2 t=raySphere(o,sun,Ra); float sl=t.y/16.0; float odR=0.0, odM=0.0;
  for(int i=0;i<16;i++){ vec3 q=o+sun*(sl*(float(i)+0.5)); float h=length(q)-Re; odR+=exp(-h/Hr)*sl; odM+=exp(-h/Hm)*sl; }
  return exp(-(bRay*odR+1.1*bMie*odM));
}
#define ATM_FN(NAME,N,M) \
vec3 NAME(vec3 dir, vec3 sun){ \
  vec3 o=vec3(0.0,Re+200.0,0.0); \
  float tmax=raySphere(o,dir,Ra).y; \
  float mu=dot(dir,sun); \
  float phaseR=3.0/(16.0*PI)*(1.0+mu*mu); \
  float g=0.78; \
  float phaseM=3.0/(8.0*PI)*((1.0-g*g)*(1.0+mu*mu))/((2.0+g*g)*pow(1.0+g*g-2.0*g*mu,1.5)); \
  float segLen=tmax/float(N); float tCur=0.0; \
  vec3 sumR=vec3(0.0), sumM=vec3(0.0); float odR=0.0, odM=0.0; \
  for(int i=0;i<N;i++){ \
    vec3 p=o+dir*(tCur+segLen*0.5); float h=length(p)-Re; \
    float hr=exp(-h/Hr)*segLen, hm=exp(-h/Hm)*segLen; odR+=hr; odM+=hm; \
    float sl=raySphere(p,sun,Ra).y/float(M); float oLR=0.0, oLM=0.0; bool ok=true; \
    for(int j=0;j<M;j++){ vec3 q=p+sun*(sl*(float(j)+0.5)); float hq=length(q)-Re; if(hq<0.0){ok=false;break;} oLR+=exp(-hq/Hr)*sl; oLM+=exp(-hq/Hm)*sl; } \
    if(ok){ vec3 att=exp(-(bRay*(odR+oLR)+1.1*bMie*(odM+oLM))); sumR+=att*hr; sumM+=att*hm; } \
    tCur+=segLen; \
  } \
  return 22.0*(sumR*bRay*phaseR+sumM*bMie*phaseM); \
}
ATM_FN(atmSky,10,4)
ATM_FN(atmFog,6,3)
`;

export const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main(){
  vDir=position;
  vec4 p=projectionMatrix*mat4(mat3(viewMatrix))*vec4(position,1.0);
  gl_Position=p.xyww;
}`;

export const SKY_FRAG = /* glsl */ `
precision highp float;
varying vec3 vDir;
uniform vec3 uSunDir; uniform float uTime; uniform float uSunDisc; uniform float uSkyGain;
${GLSL_NOISE}
${GLSL_ATMOSPHERE}

// Thin lit cloud deck. Returns rgb, a.
vec4 clouds(vec3 dir, vec3 sky, vec3 sunC){
  if(dir.y<0.015) return vec4(0.0);
  vec2 uv=dir.xz/(dir.y+0.12);
  vec2 q=uv*vec2(0.55,1.4)+vec2(uTime*0.004,0.0);
  float n=fbm(q*1.2+3.0);
  float cov=smoothstep(0.5,0.82,n+0.16*fbm(q*4.0));
  float thin=smoothstep(0.35,0.8,fbm(uv*vec2(0.3,2.4)+11.0));
  float dens=clamp(cov*0.8+thin*0.3,0.0,1.0);
  float mu=max(dot(dir,uSunDir),0.0);
  // sun-lit undersides glow orange/pink, far side stays dusky violet
  vec3 lit=sunC*(1.0+3.5*pow(mu,3.0))*vec3(1.0,0.8,0.75);
  vec3 shade=vec3(0.30,0.16,0.28)+sky*0.35;
  float edge=clamp(fbm(q*1.2+3.4)-n+0.5,0.0,1.0);
  vec3 col=mix(shade,lit,clamp(0.35+edge*0.9+pow(mu,2.0)*0.6,0.0,1.0));
  float fade=smoothstep(0.11,0.4,dir.y);
  return vec4(col*0.6,dens*fade*0.72);
}

void main(){
  vec3 dir=normalize(vDir);
  vec3 col;
  vec3 sunC=sunTransmit(uSunDir)*8.0;
  if(dir.y>=0.0){
    vec3 sky=atmSky(dir,uSunDir);
    col=sky;
    vec4 c=clouds(dir,sky,sunC);
    col=mix(col,c.rgb*(1.0+sky*0.0)+sky*0.35,c.a);
    #ifndef ENV
      float mu=dot(dir,uSunDir);
      float ang=acos(clamp(mu,-1.0,1.0));
      float disc=1.0-smoothstep(0.0058,0.0066,ang);
      float limb=0.75+0.25*(1.0-smoothstep(0.0,0.0062,ang));
      col+=sunTransmit(uSunDir)*uSunDisc*disc*limb*(1.0-c.a*0.85);
    #endif
  } else {
    vec3 h=atmSky(normalize(vec3(dir.x,0.02,dir.z)),uSunDir);
    #ifdef ENV
      col=h*0.35+vec3(0.05,0.035,0.02)*sunC*0.12;
    #else
      col=h*0.8;
    #endif
  }
  gl_FragColor=vec4(col*uSkyGain,1.0);
}`;

export const FS_VERT = /* glsl */ `
varying vec2 vUv;
void main(){ vUv=position.xy*0.5+0.5; gl_Position=vec4(position.xy,0.0,1.0); }`;

// ---- Pass 0: aerial perspective (distance fog + in-scattering tinted by the real sky) ----
export const FOG_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D tScene, tDepth;
uniform mat4 uInvProj; uniform mat4 uCamWorld;
uniform float uNear, uFar, uDensity, uGain, uGroundY, uCamY;
uniform vec3 uSunDir;
${GLSL_ATMOSPHERE}
float linZ(float d){ float n=d*2.0-1.0; return 2.0*uNear*uFar/(uFar+uNear-n*(uFar-uNear)); }
void main(){
  vec3 c=texture2D(tScene,vUv).rgb;
  float d=texture2D(tDepth,vUv).r;
  if(d<0.999999){
    vec4 v=uInvProj*vec4(vUv*2.0-1.0,d*2.0-1.0,1.0); v/=v.w;
    float dist=length(v.xyz);
    vec3 wd=normalize((uCamWorld*vec4(normalize(v.xyz),0.0)).xyz);
    float hMid=uCamY+wd.y*dist*0.5;
    float dens=uDensity*(0.3+0.7*exp(-max(hMid-uGroundY,0.0)*0.018));
    float f=1.0-exp(-dens*dist);
    vec3 fc=atmFog(normalize(vec3(wd.x,0.02+max(wd.y,0.0)*0.4,wd.z)),uSunDir)*uGain;
    c=mix(c,fc,f);
  }
  gl_FragColor=vec4(c,1.0);
}`;

// ---- Bright pass (to 1/4 res) ----
export const BRIGHT_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uThresh;
void main(){
  vec3 s=vec3(0.0);
  s+=texture2D(tSrc,vUv+uTexel*vec2(-1.5,-1.5)).rgb;
  s+=texture2D(tSrc,vUv+uTexel*vec2( 1.5,-1.5)).rgb;
  s+=texture2D(tSrc,vUv+uTexel*vec2(-1.5, 1.5)).rgb;
  s+=texture2D(tSrc,vUv+uTexel*vec2( 1.5, 1.5)).rgb;
  s*=0.25;
  s=min(s,vec3(260.0));
  float l=max(max(s.r,s.g),s.b);
  float k=max(l-uThresh,0.0)/max(l,1e-4);
  gl_FragColor=vec4(s*k,1.0);
}`;

// ---- Separable blur with stride (direction in uDir) ----
export const BLUR_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D tSrc; uniform vec2 uDir;
void main(){
  vec3 s=texture2D(tSrc,vUv).rgb*0.2270270270;
  s+=(texture2D(tSrc,vUv+uDir*1.3846153846).rgb+texture2D(tSrc,vUv-uDir*1.3846153846).rgb)*0.3162162162;
  s+=(texture2D(tSrc,vUv+uDir*3.2307692308).rgb+texture2D(tSrc,vUv-uDir*3.2307692308).rgb)*0.0702702703;
  gl_FragColor=vec4(s,1.0);
}`;

// ---- Depth of field (gather, near-field sharp for the cockpit) ----
export const DOF_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D tSrc, tDepth;
uniform vec2 uRes; uniform float uNear, uFar, uFocus, uAperture, uMaxCoc;
float hash(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
float linZ(float d){ float n=d*2.0-1.0; return 2.0*uNear*uFar/(uFar+uNear-n*(uFar-uNear)); }
float cocOf(float z){
  float c=uAperture*(z-uFocus)/z;
  c=c>0.0?min(c,uMaxCoc*0.3):min(-c,uMaxCoc);      // far field blurs gently, near field more
  return c*smoothstep(1.7,4.5,z);
}
void main(){
  vec3 base=texture2D(tSrc,vUv).rgb;
  float z0=linZ(texture2D(tDepth,vUv).r);
  float c0=cocOf(z0);
  if(c0<0.35){ gl_FragColor=vec4(base,1.0); return; }
  vec3 acc=base; float ws=1.0;
  float rot=hash(vUv*uRes)*6.2831853;
  const int TAPS=18;
  for(int i=0;i<TAPS;i++){
    float r=sqrt((float(i)+0.5)/float(TAPS))*c0;
    float a=float(i)*2.39996323+rot;
    vec2 suv=vUv+vec2(cos(a),sin(a))*r/uRes;
    float zc=linZ(texture2D(tDepth,suv).r);
    float cs=cocOf(zc);
    float w=clamp(cs-r+1.0,0.0,1.0);
    vec3 s=min(texture2D(tSrc,suv).rgb,vec3(40.0));
    acc+=s*w; ws+=w;
  }
  gl_FragColor=vec4(acc/ws,1.0);
}`;

// ---- Final composite: CA, god rays, anamorphic flare, bloom, grade, ACES, vignette, grain ----
export const COMP_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D tSrc, tDepth, tBloom, tS1, tS2, tS3, tS4, tDirt;
uniform vec2 uRes, uSun; uniform vec3 uSunCol;
uniform float uTime, uAspect, uExposure, uFade, uLetter, uGrain, uCA, uSunVis, uRays, uStreak, uBloomK, uHeadlight, uMotion;
const mat3 ACESIn=mat3(vec3(0.59719,0.07600,0.02840),vec3(0.35458,0.90834,0.13383),vec3(0.04823,0.01566,0.83777));
const mat3 ACESOut=mat3(vec3(1.60475,-0.10208,-0.00327),vec3(-0.53108,1.10813,-0.07276),vec3(-0.07367,-0.00605,1.07602));
vec3 fit(vec3 v){ vec3 a=v*(v+0.0245786)-0.000090537; vec3 b=v*(0.983729*v+0.4329510)+0.238081; return a/b; }
vec3 aces(vec3 c){ c*=1.0/0.6; c=ACESIn*c; c=fit(c); c=ACESOut*c; return clamp(c,0.0,1.0); }
vec3 srgb(vec3 c){ return mix(c*12.92,1.055*pow(c,vec3(1.0/2.4))-0.055,step(0.0031308,c)); }
float hash(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
void main(){
  vec2 uv=vUv; vec2 c=uv-0.5; vec2 ca=c*vec2(uAspect,1.0); float r2=dot(ca,ca);
  vec2 off=c*uCA*(0.25+r2*2.2);
  vec3 col;
  col.r=texture2D(tSrc,uv+off).r; col.g=texture2D(tSrc,uv).g; col.b=texture2D(tSrc,uv-off).b;
  if(uMotion>0.0005){                                   // speed-based radial motion blur (keeps the cabin crisp)
    float dd=texture2D(tDepth,uv).r;
    float far=smoothstep(0.985,0.998,dd);
    vec2 dir=-c*uMotion*(0.4+r2*3.0)*far;
    vec3 acc=col; float jt=hash(uv*uRes+uTime);
    for(int i=1;i<=6;i++){ acc+=texture2D(tSrc,uv+dir*((float(i)-0.5+jt)/6.0)).rgb; }
    col=acc/7.0;
  }

  // dirty-windscreen mask: smudges scatter the bright light
  float dirt=texture2D(tDirt,uv*vec2(uAspect,1.0)*0.55).r;

  // --- volumetric god rays (screen-space radial march toward the sun through foliage gaps)
  if(uSunVis>0.0 && uRays>0.0){
    vec2 dv=(uSun-uv);
    float dl=length(dv*vec2(uAspect,1.0));
    const int NS=56;
    vec2 stp=dv/float(NS);
    float j=hash(uv*uRes+uTime);
    vec2 p=uv+stp*j;
    float acc=0.0, w=1.0, tot=0.0;
    for(int i=0;i<NS;i++){
      float sk=step(0.999995,texture2D(tDepth,clamp(p,0.001,0.999)).r);
      acc+=sk*w; tot+=w; w*=0.968; p+=stp;
    }
    float rays=acc/tot;
    float fall=1.0/(1.0+dl*dl*3.2);
    float selfSky=step(0.999995,texture2D(tDepth,uv).r);
    float dN=texture2D(tDepth,uv).r;
    float nearK=mix(0.12,1.0,smoothstep(0.985,0.9985,dN));
    col+=uSunCol*rays*fall*uRays*uSunVis*(1.0-0.75*selfSky)*(0.75+dirt*0.9)*nearK;
  }

  // --- anamorphic streak (horizontal, cool blue) + warm halation bloom + ghosts
  vec3 st=texture2D(tS1,uv).rgb*0.25+texture2D(tS2,uv).rgb*0.45+texture2D(tS3,uv).rgb*0.8+texture2D(tS4,uv).rgb*0.95;
  col+=st*vec3(0.30,0.52,1.0)*uStreak*(1.0+dirt*1.5);
  vec3 bl=texture2D(tBloom,uv).rgb;
  col+=bl*vec3(1.0,0.78,0.62)*uBloomK*(1.0+dirt*3.5);
  // faint lens ghosts mirrored through the optical centre
  vec2 g1=0.5-c*0.55, g2=0.5-c*1.35, g3=0.5+c*0.32;
  vec3 gh=texture2D(tBloom,g1).rgb*vec3(0.5,0.8,1.0)*0.25+texture2D(tBloom,g2).rgb*vec3(1.0,0.55,0.25)*0.35+texture2D(tBloom,g3).rgb*vec3(0.4,1.0,0.7)*0.2;
  col+=gh*0.1*uStreak*smoothstep(0.0,0.4,length(c));
  // veiling glare toward the sun
  float vd=length((uv-uSun)*vec2(uAspect,1.0));
  col+=uSunCol*uSunVis*exp(-vd*2.6)*0.05*(1.0+dirt*2.0);

  col*=uExposure;
  float lum=dot(col,vec3(0.2126,0.7152,0.0722));
  col*=mix(vec3(0.93,0.99,1.07),vec3(1.07,1.0,0.90),smoothstep(0.02,1.4,lum));   // teal shadows / amber highlights
  col=mix(vec3(lum),col,1.08);
  col=aces(col);
  col*=1.0-smoothstep(0.30,1.05,length(ca*vec2(0.95,1.0)))*0.62;               // vignette
  col=srgb(col);

  // film grain (display space, stronger in shadows)
  float l2=dot(col,vec3(0.333));
  vec3 gn=vec3(hash(uv*uRes+uTime*61.0),hash(uv*uRes*1.13+uTime*37.0+7.0),hash(uv*uRes*0.87+uTime*19.0+3.0))-0.5;
  col+=(gn*0.35+vec3(dot(gn,vec3(0.333)))*0.65)*uGrain*(1.15-l2);

  // letterbox
  if(uLetter>0.5){ float vis=uAspect/2.39; if(vis<1.0){ if(abs(c.y)>0.5*vis) col=vec3(0.0); } }
  col*=uFade;
  gl_FragColor=vec4(col,1.0);
}`;
