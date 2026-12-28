/**
 * Le widget entier est une seule forme décrite par sa distance au bord : verre, goutte, disque, tube, chat, bouclier ou fil.
 * Passer d'une apparence à l'autre fond une silhouette dans l'autre ; toutes les lueurs s'éteignent avant le bord de la fenêtre.
 */
export const VERT = `#version 300 es
void main(){ vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2); gl_Position=vec4(p*2.-1.,0.,1.); }`;
export const FRAG = `#version 300 es
precision highp float;
uniform vec4 uBox;   // largeur, hauteur, rayon, coins coupés
uniform vec4 uPart;  // oreilles, queue, satellite, rondeur (vinyle)
uniform vec4 uDisc;  // x, y, rayon, angle
uniform vec4 uSig;   // basses, médiums, aigus, volume
uniform vec4 uNow;   // temps, position dans le titre, changement de pochette, apparition
uniform vec4 uHit;   // âge des quatre dernières ondes (1 = éteinte)
uniform vec4 uMode;  // calme, opaque, survol, en lecture
uniform vec4 uMisc;  // écart du satellite, balancement, bras, grand format
uniform vec4 uSlot;  // place du lecteur officiel (x, y, w, h), h = 0 sans lecteur
uniform vec4 uFace;  // disque du chat (x, y, rayon), hauteur du fil
uniform vec4 uMouse; // x, y, oreilles gauche et droite
uniform vec2 uView;  // densité, marge
uniform float uK[7]; // poids des apparences
uniform float uBand[48];
uniform vec3 uC1,uC2,uHi,uSoft;
uniform vec2 uHas;
uniform float uReal, uOpen;
uniform sampler2D uOld,uNew,uPic;
out vec4 outC;
#define T uNow.x
#define F uNow.y
#define W uBox.x
#define H uBox.y
#define live (1.-uMode.x)

float hash(vec2 p){ p=fract(p*vec2(.1031,.1030)); p+=dot(p,p.yx+33.33); return fract((p.x+p.y)*p.x*7.13); }
float ns(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }
float fbm(vec2 p){ float a=.5,s=0.; for(int i=0;i<4;i++){ s+=a*ns(p); p=mat2(1.6,1.2,-1.2,1.6)*p+3.7; a*=.5; } return s; }
float smin(float a,float b,float k){ float h=max(k-abs(a-b),0.)/k; return min(a,b)-h*h*k*.25; }
float lum(vec3 c){ return dot(c,vec3(.299,.587,.114)); }
vec3 ink(vec3 c,float t){ return c*min(1.,t/max(lum(c),.001)); }
vec3 iris(float x){ return .5+.5*cos(6.2832*(x+vec3(0.,.33,.67))); }
float band(float x){ x=clamp(x,0.,1.)*46.; int i=int(x); return mix(uBand[i],uBand[i+1],smoothstep(0.,1.,fract(x))); }
float sq(float x){ return x*x; }

float box(vec2 p,vec2 b,float r,float cut){
  r=min(r,min(b.x,b.y)); vec2 q=abs(p)-b; float d=length(max(q+r,0.))+min(max(q.x+r,q.y+r),0.)-r;
  if(cut<.01) return d; float c=max(max(q.x,q.y),(q.x+q.y+r)*.7071); return mix(d,c,cut);
}
float tri(vec2 p,vec2 a,vec2 b,vec2 c){ vec2 e0=b-a,e1=c-b,e2=a-c,v0=p-a,v1=p-b,v2=p-c; vec2 q0=v0-e0*clamp(dot(v0,e0)/dot(e0,e0),0.,1.),q1=v1-e1*clamp(dot(v1,e1)/dot(e1,e1),0.,1.),q2=v2-e2*clamp(dot(v2,e2)/dot(e2,e2),0.,1.); float s=sign(e0.x*e2.y-e0.y*e2.x); vec2 d=min(min(vec2(dot(q0,q0),s*(v0.x*e0.y-v0.y*e0.x)),vec2(dot(q1,q1),s*(v1.x*e1.y-v1.y*e1.x))),vec2(dot(q2,q2),s*(v2.x*e2.y-v2.y*e2.x))); return -sqrt(d.x)*sign(d.y); }
float ear(vec2 p,float sd,float grow){
  float g=uMisc.w,e=uPart.x,sp=mix(29.,W*.5-62.,g),bw=mix(30.,62.,g),cx=W*.5+sd*sp,k=sd<0.?uMouse.z:uMouse.w;
  vec2 tip=vec2(cx+sd*(bw*.22+k*1.2),4.+k*1.6-uSig.x*3.),a=vec2(cx-sd*bw*.42,e+10.),b=vec2(cx+sd*bw*mix(.42,.4,g),e+mix(18.,16.,g)); if(grow>0.){ vec2 m=vec2(cx+sd*bw*.1,e*.8); tip=mix(tip,m,grow); a=mix(a,m,grow); b=mix(b,m,grow); }
  return tri(p,tip,a,b)-mix(3.,4.5,g);
}
float shape(vec2 p){
  float e=uPart.x,x1=W-(H+8.)*uPart.z,d=box(p-vec2(x1*.5,(H+e)*.5),vec2(x1,H-e)*.5,uBox.z,uBox.w);
  if(e>1.) d=smin(d,min(ear(p,-1.,0.),ear(p,1.,0.)),mix(8.,14.,uMisc.w));
  if(uPart.z>.01){ float R=H*.5; d=smin(d,length(p-vec2(x1+8.*uPart.z+uMisc.x+R,R))-R+.5,13.); }
  if(uPart.w>.001) d=mix(d,length(p-uDisc.xy)-uDisc.z,uPart.w);
  return d+(1.-uNow.w)*min(W,H)*.52;
}
/** Tour du cadre, de 0 à 1 depuis le haut, dans le sens horaire. */
float turn(vec2 p){
  float e=uPart.x; vec2 b=vec2(W,H-e)*.5; p-=vec2(W*.5,(H+e)*.5); float r=max(1.,min(uBox.z,min(b.x,b.y))),a=b.x-r,v=b.y-r,q=1.5708*r,L=a+q+v; vec2 m=abs(p),k=m-vec2(a,v);
  float s=k.x>0.&&k.y>0.?a+atan(k.x,k.y)*r:(k.x>k.y?a+q+clamp(v-m.y,0.,v):clamp(m.x,0.,a)); if(k.x<=0.||k.y<=0.){ if(k.x>k.y) s=a+q+clamp(v-m.y,0.,v); }
  if(p.y>0.) s=2.*L-s; return (p.x<0.?4.*L-s:s)/(4.*L);
}
/** La pochette devient un fluide : ses couleurs s'étirent et tournent lentement. */
vec3 fluid(vec2 p,float bite){
  vec2 uv=p/max(W,H); float t=T*.09; vec2 q=vec2(ns(uv*2.4+vec2(t,-t*.7)),ns(uv*2.4+vec2(5.2-t,t*1.1))),r=vec2(ns(uv*3.1+q*1.7+t),ns(uv*3.1+q*1.5-t+8.)),w=uv+(r-.5)*(.75+uSig.x*.25);
  vec3 g=mix(uC2*.55,uC1*.8,smoothstep(.2,.8,r.x)),a=mix(g,texture(uOld,w).rgb,uHas.x),b=mix(g,texture(uNew,w).rgb,uHas.y),c=mix(a,b,bite); return max(vec3(0.),mix(vec3(lum(c)),c,1.45));
}
vec3 stars(vec2 p,float n){ vec2 g=p/n,i=floor(g),f=fract(g)-.5; float h=hash(i),t=.5+.5*sin(T*(1.+h*2.5)+h*40.); vec2 o=(vec2(hash(i+3.1),hash(i+7.7))-.5)*.6; return vec3(step(.72,h)*t*exp(-dot(f-o,f-o)*n*n*1.1)); }
vec4 hexa(vec2 p){ vec2 s=vec2(1.,1.7320508),h=s*.5,a=mod(p,s)-h,b=mod(p-h,s)-h,g=dot(a,a)<dot(b,b)?a:b,m=abs(g); return vec4(.5-max(m.x,dot(m,vec2(.5,.8660254))),0.,p-g); }

vec2 ring(float u,float k){ return vec2(cos(u*6.28318),sin(u*6.28318))*k; }
vec3 dye(vec2 p,float bite,float t){ return mix(ink(fluid(p,bite),t),ink(mix(uC2,uC1,ns(p*.012+T*.06)),t*.85),.34); }
vec3 glass(vec2 p,float d,vec2 n,float bite){
  float L=max(0.,1.+d/20.); vec3 c=dye(p-n*L*L*30.,bite,.19+uSig.x*.05);
  float w=ns(p*.02+vec2(T*.13,-T*.1)),ca=pow((1.-abs(2.*ns(p*.021+w*2.2+vec2(-T*.16,T*.12))-1.))*(1.-abs(2.*ns(p*.027-w*2.+vec2(T*.11,T*.17)+9.)-1.)),3.5); c+=ca*uSoft*(.26+uSig.y*.4)*live;
  float amp=(2.2+uSig.x*8.+uSig.y*4.)*live,xf=F*W+(sin(p.y*.075+T*2.)+.7*sin(p.y*.034-T*1.3))*amp,x=p.x-xf,on=step(.0005,F);
  c+=on*smoothstep(1.,-1.,x)*mix(uC1,uC2,p.y/H)*.17; c+=on*uHi*(exp(-abs(x)/1.3)*.6+exp(-abs(x)/14.)*.16)*smoothstep(0.,.25,p.y/H)*smoothstep(1.,.7,p.y/H);
  for(int i=0;i<5;i++){ float s=float(i)*1.7+.3,t=fract(T*(.05+.03*hash(vec2(s,1.)))+hash(vec2(s,2.))); vec2 b=vec2(hash(vec2(s,floor(T*.05+s)))*xf+sin(T+s*9.)*5.,H*(1.05-t*1.1)); float r=1.6+hash(vec2(s,4.))*2.6,k=abs(length(p-b)-r); c+=uSoft*exp(-k*2.2)*.34*live*(1.-t)*on; }
  float a=T*.35,s=dot(n,vec2(cos(a),sin(a))); c+=iris(dot(n,vec2(.35,.6))+d*.05+T*.06)*exp(-sq((d+3.6)/2.2))*.2; c+=L*L*L*uSoft*.10;
  c+=vec3(1.)*exp(d/1.1)*(.2+.8*pow(max(s,0.),6.)+.45*pow(max(-s,0.),8.)); return c;
}
vec3 island(vec2 p,float d,float u){
  float n=ns(ring(u,1.9)+vec2(T*.3,-T*.2)),m=ns(ring(u+T*.02,1.2)+7.); vec3 a=mix(mix(uC1,uHi,m),uC2,n*.6); float w=5.+15.*n*n+uSig.x*16.;
  vec3 c=a*exp(d/w)*(.34+n*.5+uSig.x*.6)*(uMode.w*.55+.45); c+=stars(p,15.)*.5*smoothstep(0.,-10.,d);
  for(int i=0;i<2;i++){ float k=fract(u-T*.085-float(i)*.5); c+=mix(uC1,uHi,k)*pow(k,18.)*smoothstep(1.,.988,k)*exp(-sq((d+1.8)/1.5))*1.5*uMode.w*live; }
  if(uPart.z>.02){ float R=H*.5; vec2 q=p-vec2(W-R+uMisc.x*.55,R); float t=atan(q.x,-q.y)/6.2832; t=t<0.?t+1.:t; float g=exp(-sq((length(q)-R+3.6)/1.15)); c=mix(c,vec3(0.),smoothstep(R,R-1.5,length(q))*uPart.z*.9)+uPart.z*g*mix(uSoft*.2,uHi,smoothstep(.006,-.006,t-F)); }
  return c;
}
vec4 disc(vec2 p,float w){
  vec2 q=p-uDisc.xy; float R=uDisc.z,r=length(q),a=atan(q.y,q.x),lab=R*.42,aa=1.2/uView.x,s=smoothstep(aa,-aa,r-R); if(s<=0.) return vec4(0.);
  float x=clamp((r-lab)/(R-lab),0.,1.),b=band((1.-x)*.7)*live,wob=sin(a*9.+uDisc.w*3.)*b*3.2,g=.5+.5*sin((r+wob)*(R<50.?2.6:1.9)); vec3 c=mix(vec3(.03,.022,.05),vec3(.085,.07,.12),g*.55);
  // Anneaux irisés : la lumière se décompose sur les sillons comme sur un vrai disque.
  float f=pow(abs(cos(a-.75+sin(T*.4)*.12)),22.)+.6*pow(abs(cos(a+.62-sin(T*.33)*.1)),30.); c+=iris(x*1.5+a*.32+T*.05)*f*(.24+uSig.x*.3)*(.55+.45*g); c+=uSoft*f*.1;
  float rf=R*.95-(R*.95-lab*1.1)*F; if(F>.0005){ c+=uC1*smoothstep(-1.,1.,r-rf)*(.13+b*.35)*step(lab,r); c+=uHi*exp(-abs(r-rf)*1.5)*.55; }
  c+=uSoft*b*.35*g*step(lab*1.05,r); c*=smoothstep(R,R-2.,r)*.35+.65; c+=mix(uC1,uHi,.5+.5*sin(a*2.+T))*exp(-abs(r-R+1.2)/.9)*(.5+uSig.x*.6);
  if(r<lab+1.){ float k=-uDisc.w; vec2 l=mat2(cos(k),sin(k),-sin(k),cos(k))*q/lab*.5+.5; vec3 v=mix(mix(uC1,uC2,l.y),texture(uPic,l).rgb,uHas.y); v*=.92+.12*f; c=mix(c,v,smoothstep(aa,-aa,r-lab)); c=mix(c,vec3(.02),smoothstep(aa,-aa,r-max(1.8,R*.035))); }
  return vec4(c,1.)*s*w;
}
vec3 neonIn(vec2 p,float d,float u){ float s=fbm(p*.017+vec2(T*.12,-T*.07)); s=fbm(p*.022+s*2.4+vec2(0.,T*.09)); vec3 k=mix(uC1,uHi,smoothstep(.35,.7,ns(p*.011+T*.05))); return vec3(.022,.014,.045)+k*(s*s*.42*(.55+uSig.x*.9)*exp(d/60.)+exp(d/13.)*.2); }
vec3 tube(vec2 p,float d,float u,vec3 a,vec3 b){
  float n=band(abs(fract(u*2.)*2.-1.)*.86)*live,o=(sin(u*87.9646+T*6.)*n*3.6+sin(u*31.4159-T*2.6)*.6*live),t=abs(d+5.+o)-1.05,sf=.002+abs(d+5.)*.0016,pl=smoothstep(sf,-sf,u-F)*mix(1.,smoothstep(0.,sf*2.,u),step(F,.995))*step(.0005,F);
  vec3 k=mix(a,b,pl); float gas=.72+.28*ns(vec2(u*46.-T*2.4*(pl*2.-1.),T*.9)),st=uMode.w*.35+.65; float flick=1.-.5*step(.93,hash(vec2(floor(T*17.),3.)))*step(uNow.z,.999);
  vec3 c=(k*(exp(-max(t,0.)/3.6)*.85+exp(-max(t,0.)/(11.+uSig.x*9.))*.34)+vec3(1.,.97,1.)*smoothstep(.9,-.5,t)*.85*gas)*st*flick; c+=vec3(1.)*exp(-sq((u-F)*620.))*exp(-abs(d+5.)/3.)*step(.0005,F);
  // Éclairs : ils courent autour du tube, plus nombreux sur les temps forts.
  for(int i=0;i<2;i++){ float z=float(i),tk=floor(T*13.+z*.5),g=smoothstep(.6-uSig.x*.25,.76-uSig.x*.25,ns(ring(u,2.2)+vec2(tk*1.7,floor(T*2.6)+z*9.)))*live*uMode.w,j=(ns(vec2(u*70.,tk*3.1+z*17.))-.5)*17.+(ns(vec2(u*210.,tk+z))-.5)*7.; float w=abs(d+5.+j); c+=mix(b,vec3(1.),.4)*(.42/(w+.42)+exp(-w/4.)*.12)*g*(.45+(1.-uHit.x)*.7); }
  return c;
}
vec3 cat(vec2 p,float d,float bite){
  float s=fbm(p*.013+vec2(T*.04,0.)),f=fbm(p*.02+s*3.-vec2(T*.03,T*.05)); vec3 c=vec3(.035,.022,.065)+ink(fluid(p,bite),.055)+mix(uC2,uC1,f)*pow(f,2.6)*(.62+uSig.x*.9); c+=mix(uSoft,vec3(1.),.4)*(stars(p,11.)*.7+stars(p+31.,19.)); 
  for(int i=0;i<2;i++){ float sd=float(i)*2.-1.,e=ear(p,sd,.42); c+=vec3(1.,.32,.86)*smoothstep(2.,-7.,e)*(.55+uSig.x*.6)*smoothstep(uPart.x+16.,uPart.x*.35,p.y); }
  if(uFace.z>0.){ vec2 q=p-uFace.xy; float r=length(q),R=uFace.z+4.,a=atan(q.x,-q.y),m=abs(a)/3.1416,b=band(m*.8)*live*mix(5.,11.,uMisc.w),st=smoothstep(.62,.28,abs(fract(a*64./6.2832)-.5)*2.); c+=mix(uC1,uHi,m)*st*smoothstep(R+1.6+b,R+.6+b,r)*smoothstep(R-.8,R+.2,r)*.95; float w=exp(-sq((r-R-3.-2.*sin(a*3.+T*1.5))/5.)); c+=uC1*w*(1.-uReal)*.4*uMode.w; }
  c+=mix(uC1,uSoft,.45)*exp(-sq((d+1.2)/1.05))*1.05; return c;
}
vec3 shield(vec2 p,float d,float u){
  float gl=step(.985-.5*(1.-uNow.z),hash(vec2(floor(p.y/3.),floor(T*14.))))*live*(1.-uNow.z); vec2 q=p+vec2(gl*14.,0.); vec4 h=hexa(q/15.); vec2 c0=h.zw*15.; float edge=smoothstep(.075,.0,h.x),cell=hash(floor(h.zw*4.+.5));
  float dist=length(c0-vec2(W*.13,H*.4))/W,e=0.; for(int i=0;i<4;i++) e+=exp(-sq((dist-uHit[i]*1.2)*11.))*(1.-uHit[i]);
  float sw=fract(T*.13)*(W+260.)-60.,tr=sw-c0.x; e+=(tr>0.?exp(-tr/46.):0.)*.55*uMode.w*live; e+=exp(-length(c0-uMouse.xy)/34.)*.8*uMode.z; float fl=ns(c0*.017+vec2(T*.22,-T*.14)); e+=smoothstep(.56,.85,fl)*.34+uSig.x*.3*cell;
  vec3 k=mix(uC1,uHi,smoothstep(.3,.8,fl+cell*.25)),c=vec3(.028,.022,.05)+k*(edge*(.07+e*.55)+e*.11*smoothstep(.0,.4,h.x)); c+=k*exp(d/7.)*.2; c*=.93+.07*sin(p.y*3.1416); c+=uHi*gl*.12;
  float y=H-6.-p.y,x0=uBox.z+10.,x1=W-uBox.z-10.,x=(p.x-x0)/(x1-x0); if(uReal>.5&&x>0.&&x<1.&&uSlot.w<1.){ float N=mix(34.,52.,uMisc.w),i=floor(x*N),b=band((i+.5)/N*.92)*mix(6.,9.,uMisc.w)*live+1.6; c+=mix(uC1*.7,uHi,step((i+.5)/N,F))*step(.18,fract(x*N))*smoothstep(-.3,.3,y)*smoothstep(b,b-.7,y)*.9; }
  return c;
}
vec3 shieldRim(vec2 p,float d,float u){
  float l=exp(-sq((d+1.2)/1.)),x=p.x/W,y=p.y/H,k=max(step(x,.24)*step(y,.62)*step(x*W+y*H,W*.36),step(.76,x)*step(.38,y)*step((1.-x)*W+(1.-y)*H,W*.36)); vec3 c=mix(uC1*.6,uHi*1.05,k)*l; float t=fract(u*2.-T*.16); c+=mix(uHi,vec3(1.),.5)*pow(t,26.)*smoothstep(1.,.985,t)*exp(-sq((d+1.2)/2.2))*1.3*uMode.w*live; return c+mix(uC1,uHi,k)*exp(-abs(d+1.2)/5.)*(.12+k*.14);
}
vec4 thread(vec2 p){
  float x0=14.,x2=W-14.,y=uFace.w,xf=mix(x0,x2,F),b=xf-p.x,env=min(1.,max(b,0.)/26.)*exp(-max(b,0.)/150.),a=(band(fract(max(b,0.)/380.))*7.+(1.-uReal)*uMode.w*1.7)*live,ly=y+sin(p.x*.17-T*6.)*a*env,on=step(x0,p.x)*step(p.x,x2),s=p.y-ly; vec3 k=mix(uC1,uHi,smoothstep(x0-40.,max(xf,x0+1.),p.x));
  float play=step(p.x,xf)*on,c=exp(-sq(s/.95)); vec4 o=vec4(k,1.)*c*play+vec4(vec3(.75),.75)*.34*exp(-sq((p.y-y)/.7))*on*(1.-play);
  float up=max(0.,-s),n=ns(vec2(p.x*.045-T*.35,T*.4)); o+=vec4(k,.75)*play*exp(-up/(5.+18.*n*n+uSig.x*12.))*step(s,0.)*(.1+n*.24)*(uMode.w*.7+.3)*live;
  // Une fumée monte de la tête de lecture.
  float h=y-p.y; if(h>0.){ float dx=p.x-xf+(ns(vec2(p.y*.06+T*1.1,2.))-.5)*h*.75,w=1.6+h*.16; o+=vec4(mix(uHi,uSoft,h/50.),.8)*exp(-sq(dx/w))*exp(-h/(20.+uSig.x*22.))*.55*uMode.w*live; }
  return o+vec4(1.)*smoothstep(3.2,2.2,length(p-vec2(xf,y)));
}
vec4 over(vec4 a,vec4 b){ return b+a*(1.-b.a); }
vec4 add(vec4 a,vec3 c){ return vec4(a.rgb+c,max(a.a,min(1.,max(c.r,max(c.g,c.b))*.9))); }

void main(){
  vec2 full=vec2(W,H)+uView.y*2.,g=vec2(gl_FragCoord.x,full.y*uView.x-gl_FragCoord.y)/uView.x,p=g-uView.y; float aa=.8/uView.x,d=shape(p);
  vec2 m=min(g,full-g); float fade=smoothstep(1.,17.,min(m.x,m.y));
  float mx=0.; int top=0; for(int i=0;i<7;i++) if(uK[i]>mx){ mx=uK[i]; top=i; } float K0=uK[0],K1=uK[1],K2=uK[2],K3=uK[3],K4=uK[4],K5=uK[5],K6=uK[6],flatV=K2*(1.-uPart.w);
  vec4 o=vec4(0.);
  if(d>-2.){
    float s=shape(p-vec2(0.,5.)); o.a=.5*exp(-max(s,0.)/10.)*(1.-K6*(1.-uMode.y)*(1.-uMode.z*.5)); float x=max(d,0.); vec3 k=mix(uC1,uHi,.5+.5*sin(turn(p)*6.2832+T*.5));
    vec3 c=k*exp(-x/(6.+uSig.x*11.))*(K0*.3+K1*.24+K2*.34+K5*.3)*(.55+uMode.w*.45)*(1.+uSig.x);
    if(K4>.01){ vec2 q=p-vec2(W,H)*.5; float a=atan(q.y,q.x),n=ns(vec2(cos(a),sin(a))*(4.6+length(q)*.004)+vec2(0.,T*.7)),n2=ns(vec2(cos(a),sin(a))*(9.+length(q)*.01)-vec2(T*.9,T*.5)); c+=mix(uC1,uHi,n2*n)*exp(-x/(2.5+19.*n*n2*(.75+uSig.x)))*K4*(.42+n*.75)*mix(.5,1.,uMode.w); }
    for(int i=0;i<4;i++){ float a=uHit[i]; if(a<1.) c+=mix(uC1,uHi,a)*exp(-sq((d-a*32.)/(1.2+a*2.4)))*sq(sq(1.-a))*.8*(1.-K3)*(1.-K6)*live; }
    o=add(o,c);
  }
  if(uPart.y>.02){ // La queue : la lumière la parcourt de la base à la pointe pendant le titre.
    float u=mix(.72,1.,uMisc.w),sw=uMisc.y+sin(T*1.5)*4.*live,bd=1e3,bt=0.; vec2 a=vec2(W-uBox.z*mix(.95,.7,uMisc.w),H-9.),b=a+vec2(50.,34.)*u,c=vec2(W+27.*u+sw*.35,H-20.*u),e=vec2(W+13.*u+sw*.8,H-74.*u),l=a; if(p.x>a.x-20.&&p.y>e.y-24.) for(int i=1;i<=16;i++){ float t=float(i)/16.,n=1.-t; vec2 q=n*n*n*a+3.*n*n*t*b+3.*n*t*t*c+t*t*t*e,v=q-l,w=p-l; float h=clamp(dot(w,v)/dot(v,v),0.,1.),k=t-(1.-h)/16.,z=length(w-v*h)-(8.-4.6*k)*u*uPart.y; if(z<bd){ bd=z; bt=k; } l=q; }
    float tw=uPart.y*uNow.w; o=add(o,uC1*exp(-max(bd,0.)/(3.5+uSig.x*4.))*.5*tw); float s=smoothstep(aa,-aa,bd)*tw; vec3 tc=vec3(.04,.026,.075)+mix(uC1,uSoft,.4)*exp(-sq((bd+1.)/1.)); float r=smoothstep(.02,-.02,bt-F)*step(.0005,F); tc+=mix(uC1,uHi,bt)*r*exp(-sq((bd+4.2-2.*bt)/1.7))*1.15; o=over(o,vec4(tc,1.)*s);
  }
  float in_=smoothstep(aa,-aa,d);
  if(in_>0.){
    vec2 e=vec2(1.,0.),n=vec2(shape(p+e)-shape(p-e),shape(p+e.yx)-shape(p-e.yx)); n/=max(length(n),.0001); float u=turn(p),bite=1.,br=0.;
    // Changement de titre : la nouvelle pochette brûle l'ancienne depuis sa vignette.
    if(uNow.z<1.){ float r=length(p-vec2(H*.4,H*.45))/length(vec2(W,H))+(ns(p*.045)-.5)*.3,z=uNow.z*1.45-.12-r; bite=smoothstep(-.02,.05,z); br=exp(-abs(z)*22.)*(1.-uNow.z); }
    vec3 c=vec3(0.); float a=0.;
    if(K0>.01){ c+=glass(p,d,n,bite)*K0; a+=K0*.95; } if(K1>.01){ c+=island(p,d,u)*K1; a+=K1; } if(K3>.01){ c+=neonIn(p,d,u)*K3; a+=K3*.96; } if(K4>.01){ c+=cat(p,d,bite)*K4; a+=K4; } if(K5>.01){ c+=(shield(p,d,u)+shieldRim(p,d,u))*K5; a+=K5*.96; }
    if(K2>.01){ vec3 v=dye(p,bite,.12); vec2 q=p-uDisc.xy; float an=atan(q.y,q.x); v+=mix(uC1,uHi,.5+.5*sin(an*3.+T*.4))*pow(.5+.5*sin(an*11.+T*.5+ns(q*.02)*5.),5.)*exp(-length(q)/150.)*.24*live; v+=uSoft*exp(-sq((d+.9)/.9))*.3+iris(u*2.+T*.05)*exp(-sq((d+3.)/2.))*.14; c+=v*K2; a+=K2; }
    if(K6>.01){ float z=max(uMode.y,.42+uMode.z*.46); c+=(vec3(.035,.026,.06)+ink(fluid(p,bite),.09)*uMode.z+uSoft*exp(-sq((d+.8)/.8))*(.1+uMode.z*.25))*z*K6; a+=z*K6; }
    c=mix(c,vec3(.03,.022,.05)*a,uMode.y*.72); c+=(mix(uHi,uC1,.5+.5*sin(p.x*.1))*br*1.1+uSoft*exp(-length(p-uMouse.xy)/62.)*.13*uMode.z*live)*max(a,.4);
    // Le lecteur officiel éclaire la carte autour de lui, sans jamais être recouvert.
    if(uSlot.w>1.){ float s=box(p-uSlot.xy-uSlot.zw*.5,uSlot.zw*.5,12.,0.); vec3 k=ink(fluid(p*1.4,bite),.5); c+=k*exp(-max(s,0.)/(9.+4.*sin(T*1.1)*uMode.w))*.6*(.4+uMode.w*.6); c+=mix(uC1,uHi,.5+.5*sin(turn(p)*12.566-T*1.4))*exp(-sq((s-1.4)/1.))*.7; }
    a=min(a,1.); o=over(o,vec4(min(c,vec3(1.)),a)*in_);
  }
  if(K2>.01){ o=over(o,disc(p,K2*uNow.w)); float R=uDisc.z; if(R>50.){ // Bras de lecture et étincelles à la pointe.
      float lab=R*.42,rf=R*.95-(R*.95-lab*1.1)*F,ta=-.62-(1.-uMisc.z)*.34,nr=uMisc.z>.4?rf:R*1.03; vec2 z=uDisc.xy+vec2(cos(ta),sin(ta))*nr,pv=uDisc.xy+vec2(R*.93,-R*.9),md=uDisc.xy+vec2(R*1.,-R*.56),l=pv; float bd=1e3; for(int i=1;i<=8;i++){ float t=float(i)/8.; vec2 q=mix(mix(pv,md,t),mix(md,z,t),t),v=q-l; bd=min(bd,length(p-l-v*clamp(dot(p-l,v)/dot(v,v),0.,1.))); l=q; }
      o=over(o,vec4(vec3(.84,.8,.92),1.)*smoothstep(1.4+aa,1.4-aa,bd)*K2); float pr=length(p-pv); o=over(o,vec4(mix(vec3(.16,.12,.25),uSoft,smoothstep(1.4,.4,abs(pr-4.6))),1.)*smoothstep(5.6+aa,5.6-aa,pr)*K2);
      vec3 s=uHi*exp(-length(p-z)/3.2)*1.2; for(int i=0;i<6;i++){ float h=hash(vec2(float(i),7.)),t=fract(T*(.7+h*.8)+h),an=-.3-h*2.4; vec2 b=z+vec2(cos(an),sin(an))*t*(12.+h*15.)+vec2(0.,t*t*13.); s+=mix(vec3(1.),uC1,t)*exp(-dot(p-b,p-b)*1.5)*(1.-t)*uMode.w*live; } o=add(o,s*K2); } }
  if(K3>.01) o=add(o,tube(p,d,turn(p),uC1,uHi)*K3*uNow.w);
  if(K6>.01){ vec4 t=thread(p)*K6*uNow.w; o=vec4(o.rgb*(1.-min(t.a,1.)*.4)+t.rgb,min(1.,o.a+t.a)); }
  if(uNow.w<1.) o=add(o,mix(uHi,uC1,.4)*exp(-abs(d)/3.)*(1.-uNow.w)*1.2);
  o*=fade; o.rgb+=(hash(gl_FragCoord.xy)-.5)/255.*step(.01,o.a); outC=vec4(min(o.rgb,vec3(o.a)),o.a);
}`;
