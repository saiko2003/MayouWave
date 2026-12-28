import type { SceneId } from '@shared/types';

/** Effets du moteur visuel. Chacun ne reçoit que des grandeurs issues du signal décodé (basses, médiums, aigus, 48 bandes). */
export type ShaderId = SceneId | 'sea' | 'mist';
const HEAD = `#version 300 es
precision highp float;
uniform vec2 R; uniform float T,P,B,M,H,V,K,I,D,G,W,ANG,HASA,PR; uniform vec3 C1,C2,C3,BG; uniform vec2 PTR;uniform vec3 OFF; uniform sampler2D F,A; uniform int OCT;
out vec4 o;
#define TAU 6.2831853
float h11(float p){p=fract(p*.1031);p*=p+33.33;p*=p+p;return fract(p);}
float h21(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
vec2 h22(vec2 p){vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));q+=dot(q,q.yzx+33.33);return fract((q.xx+q.yz)*q.zy);}
float ns(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*f*(f*(f*6.-15.)+10.);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float a=.5,s=0.,n=0.;for(int i=0;i<6;i++){if(i>=OCT)break;s+=a*ns(p);n+=a;p=mat2(1.6,1.2,-1.2,1.6)*p+7.3;a*=.5;}return s/n;}
mat2 rot(float a){float c=cos(a),s=sin(a);return mat2(c,-s,s,c);}
float band(float x){x=clamp(x,.0,.98)*48.;float i=floor(x),f=x-i;f=f*f*(3.-2.*f);return texture(F,vec2((i+f+.5)/48.,.5)).r;}
float tri(vec2 p,vec2 a,vec2 b,vec2 c){vec2 e0=b-a,e1=c-b,e2=a-c,v0=p-a,v1=p-b,v2=p-c;vec2 q0=v0-e0*clamp(dot(v0,e0)/dot(e0,e0),0.,1.),q1=v1-e1*clamp(dot(v1,e1)/dot(e1,e1),0.,1.),q2=v2-e2*clamp(dot(v2,e2)/dot(e2,e2),0.,1.);float s=sign(e0.x*e2.y-e0.y*e2.x);vec2 d=min(min(vec2(dot(q0,q0),s*(v0.x*e0.y-v0.y*e0.x)),vec2(dot(q1,q1),s*(v1.x*e1.y-v1.y*e1.x))),vec2(dot(q2,q2),s*(v2.x*e2.y-v2.y*e2.x)));return -sqrt(d.x)*sign(d.y);}
/* Silhouette de la marque : un disque et deux oreilles. e dresse les oreilles. */
float cat(vec2 p,float e){float c=length(p)-1.;p.x=abs(p.x);float t=tri(p,vec2(.34,.66),vec2(.86,1.06+.12*e),vec2(.90,.24))-.055;float k=.17,h=clamp(.5+.5*(t-c)/k,0.,1.);return mix(t,c,h)-k*h*(1.-h);}
float ear(vec2 p,float e){p.x=abs(p.x);return tri(p,vec2(.56,.80),vec2(.80,.92+.08*e),vec2(.83,.52))-.03;}
float star(vec2 p,float dens,float tw){vec2 g=floor(p),f=fract(p)-.5;vec2 r=h22(g);if(r.x>dens)return 0.;vec2 q=f-(h22(g+3.1)-.5)*.7;float s=.012+.03*r.y*r.y;float d=length(q);return smoothstep(s,0.,d)*(.45+.55*sin(T*(.6+3.*r.y)+r.x*90.))+tw*.0022/(d*d+.003)*step(.8,r.y);}
`;
const TAIL = `
void main(){vec2 uv=gl_FragCoord.xy/R,p=(gl_FragCoord.xy-.5*R)/R.y;p+=PTR*.012*G;p=(p-OFF.xy)*OFF.z;vec3 c=scene(uv,p);c=1.-exp(-max(c,0.)*1.25);c+=(h21(gl_FragCoord.xy+fract(T)*61.)-.5)/200.;o=vec4(c,1.);}`;

const S: Record<ShaderId, string> = {
  aurora: `
/* Aurore en volume : le rayon traverse des couches de plus en plus hautes, puis se reflète dans le lac. */
float veil(vec2 q,float sh){q+=vec2(ns(q*.55+P*.02),ns(q*.55+9.-P*.025))*1.9*(.5+.5*G);float a=ns(q*vec2(1.1,.42)+vec2(0.,P*.03)),b=ns(q*vec2(2.6,.8)-vec2(P*.05,sh));float r=1.-abs(a*2.-1.);r=pow(r,7.);return r*(.35+1.1*b*b);}
vec3 sky(vec3 d){
  vec3 c=mix(C1*.035+BG*.9,BG*.22,clamp(d.y*1.6,0.,1.));c+=vec3(.8,.82,1.)*star(d.xy/d.z*15.,.20*D,H*D)*smoothstep(.02,.2,d.y);
  float j=h21(gl_FragCoord.xy);vec3 a=vec3(0.);
  for(int i=0;i<30;i++){float t=(float(i)+j)/30.,h=.75+t*(1.05+.55*B);vec2 q=d.xz*h/(d.y+.16);
    float v=veil(q*1.25,t*.7)*(.55+1.5*band(fract(q.x*.11+.5)*.7));vec3 k=mix(C3,C1,smoothstep(.0,.26,t));k=mix(k,C2,smoothstep(.30,.95,t));
    a+=k*v*exp(-t*(3.1-1.5*B))*smoothstep(0.,.05,t);}
  return c+a*.20*(.65+1.25*B+.5*V)*I*smoothstep(-.02,.13,d.y);}
float sit(vec2 q){float b=length((q-vec2(.0,.36))*vec2(1.28,.88))-.36;b=min(b,length((q-vec2(.02,.12))*vec2(.72,1.6))-.24);vec2 h=(q-vec2(-.05,.88))/.215;b=min(b,cat(h,.3+K)*.215);
  vec2 t=q-vec2(.42,.10);float w=.10*sin(P*.9);float tl=abs(length((t-vec2(-.03+w*.3,.10))*vec2(1.,1.))-.18)-.034;tl=max(tl,-(t.x+.06));return min(b,tl);}
vec3 scene(vec2 uv,vec2 p){
  float hz=-.17;vec2 q=vec2(p.x,p.y-hz);bool wat=q.y<0.;float y=abs(q.y);
  if(wat){float w=.012+.05*y;q.x+=(ns(vec2(p.x*7.,p.y*70.-P*.9))-.5)*w*(1.+2.*B);y+=(ns(vec2(p.x*4.+3.,p.y*95.+P*1.1))-.5)*w*1.6;}
  vec3 c=sky(normalize(vec3(q.x,max(y,.0)+.004,.92)));
  float ridge=.045+.085*fbm(vec2(p.x*1.5+2.,3.))+.018*ns(vec2(p.x*13.,1.));ridge*=1.-.55*exp(-pow((p.x-.52)*3.2,2.));
  float m=smoothstep(.004,-.004,y-ridge);vec3 rock=BG*.20+C1*.010;c=mix(c,rock,m*(wat?.88:1.));
  if(wat)c*=mix(.72,.34,smoothstep(0.,.36,-q.y));
  c+=mix(C1,C3,.45)*exp(-abs(p.y-hz)*60.)*.22*(.4+1.2*B)*I;
  vec2 g=vec2(p.x+R.x/R.y*.5-.42,p.y-hz+.17)/.155;float bank=p.y-(hz-.155+.045*ns(vec2(p.x*3.,8.))-.16*smoothstep(.0,.55,p.x+R.x/R.y*.5-.55));
  float ct=min(sit(g)*.155,bank);c=mix(c,BG*.10,smoothstep(.0025,-.0015,ct));c+=mix(C2,C3,.4)*smoothstep(.006,.0,abs(ct))*.30*(.4+B)*I;
  return c;}`,
  nebula: `
vec3 scene(vec2 uv,vec2 p){
  p*=rot(sin(P*.03)*.12*G);vec2 q=p*1.35;
  vec2 a=vec2(fbm(q+vec2(0.,P*.035)),fbm(q+vec2(5.2,1.3-P*.03)));
  vec2 b=vec2(fbm(q+2.3*a+vec2(1.7,9.2)+P*.022),fbm(q+2.3*a+vec2(8.3,2.8)));
  float f=fbm(q+(2.1+.5*M)*b);
  vec3 c=BG*.55;
  float d=smoothstep(.28,.86,f);
  c+=mix(C1*.55,C2,smoothstep(.3,.75,b.x))*d*d*(1.15+1.1*B)*I*1.5;
  c+=C3*pow(smoothstep(.52,.9,a.y*f*1.65),2.)*(.35+.9*M)*I*.8;
  float core=exp(-length((p-vec2(.16,.06))*vec2(1.,1.3))*(3.6-1.3*B));c+=mix(C2,vec3(1.),.25)*core*(.30+.75*B+.4*K)*f*I*1.5;
  c*=1.-.72*smoothstep(.44,.7,fbm(q*2.1-b*1.6+3.));
  for(int i=0;i<3;i++){float z=float(i);c+=mix(vec3(1.),C2,.3*z)*star(p*(8.+z*8.)+z*17.+vec2(P*.012*(3.-z),0.)*G,(.16+.10*z)*D,H*D*.9)*(.9-.22*z);}
  return c*(1.-.45*dot(p,p));}`,
  pulse: `
/* Un voile tissé de cordes : chacune vibre avec sa part du spectre, la lumière court dessus à chaque battement. */
float f1(float x,float z){float e=exp(-x*x*.95);return e*(sin(x*2.1+P*.55+z*.62)*(.12+.17*B)+sin(x*4.7-P*.8+z*1.05)*(.03+.10*M)+(band(abs(x)*.55+.01)-.25)*.20*sin(x*9.+P*1.3+z*1.7));}
vec3 scene(vec2 uv,vec2 p){
  vec3 c=BG*.5+C1*.12*exp(-abs(p.y)*(4.8-2.4*B))*exp(-p.x*p.x*1.1)*(.4+1.4*B)*I;float px=1.1/R.y;
  float a=f1(p.x,-3.)*.8,b=f1(p.x,3.)*1.2,lo=min(a,b),hi=max(a,b);float in_=smoothstep(0.,.05,p.y-lo)*smoothstep(0.,.05,hi-p.y);c+=mix(C1,C2,smoothstep(lo,hi,p.y))*in_*(.05+.13*V)*I*exp(-p.x*p.x*.8);
  float run=fract(P*.16);
  for(int i=0;i<22;i++){float z=float(i)/21.*2.-1.,zz=z*3.;float y=f1(p.x,zz),dy=(f1(p.x+.006,zz)-y)/.006;
    float d=abs(p.y-y*(1.+.22*z))/sqrt(1.+min(dy*dy,14.));float w=px*.75+.0011*exp(-z*z*7.);
    vec3 q=mix(C1,C2,.5+.5*z);q=mix(q,C3,exp(-z*z*22.)*.85);
    float ln=smoothstep(w*1.7,w*.3,d),glow=.0019/(d+.011);
    float pk=exp(-pow((abs(p.x)-(run*1.25+z*.10))*13.,2.))*(.25+1.1*K);
    float dep=.45+.55*sin(z*3.+P*.4+p.x*1.8);
    c+=q*(ln*(.26+.42*dep)+glow)*(.42+.95*V+.4*B)*I*(1.-.3*abs(z))+mix(q,vec3(1.),.45)*(ln*.9+glow*2.2)*pk*I*.8;}
  c+=C2*star(vec2(p.x*20.+P*.25,p.y*20.+sin(p.x*3.+P*.3)),.07*D,H*D)*exp(-abs(p.y)*3.5);
  return c*(1.-.28*dot(p,p));}`,
  liquid: `
float field(vec2 p){float s=0.;for(int i=0;i<7;i++){float z=float(i);vec2 q=vec2(sin(P*(.19+.031*z)+z*2.1)*(.62+.10*z*.5),cos(P*(.23+.027*z)+z*1.3)*.33)*G*1.05+vec2((z-3.)*.055,0.);float r=.070+.060*h11(z+2.)+.045*B*(1.-.5*mod(z,2.))+.055*band(z/7.);vec2 d=p-q;d*=rot(z);d.x*=1.+.25*sin(P*.5+z);s+=r*r/(dot(d,d)+.0012);}return s;}
vec3 back(vec2 p){float a=fbm(p*1.7+vec2(P*.05,-P*.03));vec3 c=BG*.75;c+=C1*exp(-length(p-vec2(-.55,.25))*2.3)*.62;c+=C2*exp(-length(p-vec2(.62,-.22))*2.5)*.55;c+=C3*exp(-length(p-vec2(.25,.5))*3.6)*.32;c*=.55+.9*a;vec2 t=(p*vec2(R.y/R.x,1.)*.72+.5);t.y=1.-t.y;c=mix(c,pow(textureLod(A,t+(a-.5)*.05,0.).rgb,vec3(1.9))*.75+c*.35,HASA*.62);
  float g=smoothstep(.035,.0,abs(fract((p.x+p.y*.35+.05*sin(p.y*6.+P*.4))*5.5)-.5))*.05;return c+g*mix(C1,C2,.5);}
vec3 scene(vec2 uv,vec2 p){
  float f=field(p);vec2 e=vec2(.0035,0.);vec2 g=vec2(field(p+e.xy)-field(p-e.xy),field(p+e.yx)-field(p-e.yx))/(2.*e.x);
  float lf=log(f+.001);vec2 n=g/(f+.001);float th=smoothstep(0.,.9,lf);vec3 N=normalize(vec3(-n*.17*(1.05-th),.32+th*.9));
  float in_=smoothstep(-.03,.05,lf-.10);
  vec3 bg=back(p)*I;
  vec2 rf=p-N.xy*.36*(1.-.35*th);vec3 gl;gl.r=back(rf*1.02).r;gl.g=back(rf).g;gl.b=back(rf*.98).b;gl=gl*1.35*I+C1*.035;
  float fr=pow(1.-clamp(N.z,0.,1.),2.2);gl+=mix(C2,vec3(1.),.35)*fr*.9*I;
  vec3 L=normalize(vec3(-.45,.75,.62));float sp=pow(max(dot(reflect(-L,N),vec3(0,0,1)),0.),46.);gl+=vec3(1.)*sp*(.75+.8*H);
  vec3 L2=normalize(vec3(.7,-.5,.5));gl+=C3*pow(max(dot(reflect(-L2,N),vec3(0,0,1)),0.),22.)*(.35+.6*M);
  float rim=exp(-abs(lf-.12)*16.);gl+=mix(C1,C2,uv.x)*rim*(.35+.7*B);
  vec3 c=mix(bg*(1.-.38*exp(-abs(lf+.12)*4.)),gl,in_);
  return c;}`,
  dust: `
vec3 scene(vec2 uv,vec2 p){
  float r=length(p);vec3 c=BG*.5;
  float lane=fbm(vec2(p.x*1.5+P*.02,(p.y+p.x*.32)*3.2));float s=exp(-pow((p.y+p.x*.32)*2.5,2.));float cd=cat((p+vec2(0.,.03))*rot(sin(P*.15)*.05)/.30,.3+K),con=smoothstep(.18,.62,V+.35*K);
  c+=(C1*.55*lane+C2*.35*lane*lane)*s*(.7+1.1*B)*I;c+=C2*exp(-r*4.6)*(.16+.6*B)*I;
  vec2 a=p*rot(P*.018*G);
  for(int i=0;i<9;i++){float z=fract(float(i)/9.+P*.022*(.6+.4*G)),sc=mix(17.,1.3,z),fd=smoothstep(0.,.25,z)*smoothstep(1.,.82,z);
    vec2 q=a*sc*(1.-.07*K*z)+float(i)*13.7;q+=vec2(sin(P*.17+float(i)),cos(P*.13+float(i)*2.))*.25;vec2 g=floor(q),f=fract(q)-.5;
    for(int k=0;k<2;k++){vec2 h=h22(g+float(k)*31.7);if(h.x>.62*D)continue;vec2 v=f-(h22(g+9.1+float(k)*5.)-.5)*.72;float d=length(v),b=band(h.y*.95);
      float sz=(.016+.034*h.y*h.y)*(1.+1.5*b),blur=mix(.35,1.,abs(z-.45)*1.7);
      float dot_=smoothstep(sz*(1.+blur),sz*.25,d)/(1.+blur*1.4),tw=.35+.65*sin(T*(.8+4.*h.x)+h.y*40.);
      vec3 q2=h.x<.16?C3:mix(C2,vec3(1.),h.y*.5);if(h.y<.38)q2=mix(C1,C2,.35);
      c+=q2*dot_*fd*(.35+.55*tw+1.5*b)*I;
      float gl=max(0.,h.y-.72)*3.4*H*D;c+=q2*gl*fd*(.0010/(abs(v.x)*abs(v.y)*9.+.0016*(1.+d*42.)))*exp(-d*13.);}}
  /* Quand la musique monte, la poussière se condense en silhouette. */
  for(int L=0;L<3;L++){float sc=46.+float(L)*21.;vec2 q=p*sc+float(L)*7.3;q+=(vec2(ns(p*3.+P*.10+float(L)),ns(p*3.+5.-P*.09))-.5)*sc*.34*(1.-con);vec2 g=floor(q),h=h22(g+float(L)*51.),v=fract(q)-.5-(h-.5)*.6;
    float near=exp(-abs(cd)*mix(5.,15.,con))+.22*con*smoothstep(0.,-.2,cd)*h.y;float on=step(h.x,near*.95*D);float sz=.10+.16*h.y;
    c+=mix(mix(C1,C2,h.y),mix(C3,vec3(1.),.35),step(.80,h.y))*on*smoothstep(sz,sz*.15,length(v))*(.10+1.25*con)*(.55+.45*sin(T*(1.+3.*h.y)+h.x*60.)+.8*H)*I;}
  c+=C1*exp(-abs(cd)*3.2)*con*.22*(.5+B)*I;
  return c*(1.-.32*r*r);}`,
  vinyl: `
vec3 scene(vec2 uv,vec2 p){
  float r=length(p),a=atan(p.x,p.y);float R0=.345*(1.+.018*B);
  vec3 c=BG*.55;c+=mix(C1,C2,.5+.5*sin(a+P*.2))*exp(-max(r-R0,0.)*(6.8-2.6*B))*(.24+.62*B)*I;
  /* Les sillons quittent le disque : chaque onde garde la forme du spectre et s'éloigne. */
  float an=abs(a)/3.14159265;
  for(int i=0;i<9;i++){float t=fract(float(i)/9.+P*.045),rr=R0+.030+t*.36;float am=(band(an*.86+.01)*(1.-t*.55)*.105+.018*sin(a*9.+P*.8+t*9.)*M)*I*smoothstep(0.,.10,t);
    float dr=abs(r-rr-am),w=1.2/R.y+.0016*(1.-t);vec3 q=mix(mix(C2,vec3(1.),.2),C1,smoothstep(0.,.55,t));q=mix(q,C3,smoothstep(.10,.32,am*2.6)*(1.-t));
    c+=q*(smoothstep(w*2.2,w*.4,dr)*.62+.0013/(dr+.007))*pow(1.-t,1.6)*(.42+.9*V+.5*K)*step(R0,r)*I;}
  if(r<R0+.004){float g=.5+.5*sin(r*1150.),tr=smoothstep(.012,.0,abs(fract(r*21.)-.5)*.05);
    float hl=pow(abs(cos(a*1.-.75+.15*sin(P*.2))),26.)+.55*pow(abs(cos(a+.62)),40.);
    vec3 d=vec3(.012,.009,.02)+vec3(.030,.024,.045)*g;d+=mix(vec3(.55),C2,.45)*hl*(.13+.12*g)*(1.+.7*V);d+=C1*.12*smoothstep(R0*.75,R0,r)*(.35+B);d*=1.-.45*tr;
    float lab=.158;vec2 q=p*rot(ANG)/lab*.5+.5;vec3 art=mix(mix(C1,C2,q.y),pow(texture(A,vec2(q.x,1.-q.y)).rgb,vec3(1.6))*1.25,HASA);
    float l=smoothstep(lab+.002,lab-.002,r);d=mix(d,art,l);d+=vec3(.5)*smoothstep(.003,0.,abs(r-lab))*.25;d=mix(d,BG*.4,smoothstep(.0135,.0115,r));d+=C2*smoothstep(.002,0.,abs(r-.0135))*.3;
    c=mix(c,d,smoothstep(R0+.002,R0-.001,r));c+=mix(C1,C2,uv.y)*smoothstep(.0035,0.,abs(r-R0))*(.5+.8*B);}
  float ap=mod(a+TAU,TAU)/TAU,arc=smoothstep(.0030,.0008,abs(r-(R0+.0125)));c+=C3*arc*step(ap,PR)*1.15+vec3(.3,.25,.4)*arc*.25;vec2 hd=vec2(sin(PR*TAU),cos(PR*TAU))*(R0+.0125);c+=C3*(smoothstep(.0075,.005,length(p-hd))+.00012/(dot(p-hd,p-hd)+.0002))*step(.0001,PR);
  c+=C2*star(p*17.+3.,.10*D,H*D)*smoothstep(R0+.1,R0+.3,r)*.7;return c;}`,
  saiko: `
vec3 scene(vec2 uv,vec2 p){
  float s=.335*(1.+.045*B+.03*K);vec2 q=(p+vec2(0.,.035))/s;q*=rot(sin(P*.21)*.035*G);float e=.35+K*1.1+B*.4,a=atan(q.x,q.y);
  float d=cat(q,e);vec3 c=BG*.45;
  c+=mix(C1,C2,.5+.5*sin(P*.3+q.x))*exp(-max(d,0.)*(2.5-1.05*B))*(.30+.70*B)*I;
  float v=band(abs(a)/3.1416*.9)*.32+.05*B;
  for(int i=0;i<4;i++){float z=float(i),t=fract(P*.075+z*.25),w=cat(q/(1.+t*1.5),e)*(1.+t*1.5);c+=mix(C1,C3,t*.55)*smoothstep(.030+.03*t,0.,abs(w))*(1.-t)*(1.-t)*smoothstep(0.,.12,t)*(.16+.85*B)*I;}
  float o1=d-v*.55-.05;c+=mix(C1,C2,.7)*smoothstep(.014,0.,abs(o1))*(.25+.9*M)*I;c+=C3*smoothstep(.010,0.,abs(d-v-.075))*(.10+1.1*H)*I;
  float inn=smoothstep(.01,-.01,d);vec3 f=vec3(.010,.006,.018);
  float r=length(q);f+=C1*.24*(.5+.5*sin(r*72.))*smoothstep(.96,.55,r)*smoothstep(.40,.62,r)*(.22+.55*band(clamp((.98-r)*1.6,0.,1.)))*(.35+.65*pow(abs(cos(a-.9)),3.));
  float er=ear(q,e);f+=mix(C1,C2,.75)*smoothstep(.02,-.02,er)*(.35+.9*M+.6*K)*I;
  /* Regard en amande : il s'ouvre avec la musique et cligne ; la mèche en cache la moitié. */
  float bl=1.-smoothstep(.965,.985,fract(T*.13))*smoothstep(1.,.99,fract(T*.13)),eo=(.030+.085*smoothstep(.06,.5,V)+.035*K)*bl;
  for(int k=0;k<2;k++){float sd=k==0?-1.:1.;vec2 y=q-vec2(sd*.36-.02,-.10);y.x*=-sd;y*=rot(-.30);float u=y.x/.235,lid=eo*(1.-u*u)*(1.+.35*u),ey=max(abs(y.y+.015*u)-lid,abs(u)-1.);float iris=smoothstep(.30,.05,length(y));
    float sl=smoothstep(.012,-.012,abs(y.x)-.034*sqrt(max(0.,1.-pow(y.y/max(eo,.02),2.))));vec3 ec=mix(C3*.35,mix(C3,vec3(1.),.35),iris);f+=(ec*smoothstep(.012,-.012,ey)*(1.-sl)*(.8+.9*H)+C3*exp(-max(ey,0.)*8.)*.13*(.35+B+K)*(1.-sl))*I;}
  vec2 h=q-vec2(-.42,.18);float sw=.018*sin(P*.7+q.y*3.);for(int k=0;k<3;k++){float z=float(k);vec2 o1=vec2(-.50+z*.13+sw,.10-z*.10),o2=vec2(-.80+z*.12+sw,-.08-z*.07);float st=max(length(q-o1)-1.02+z*.10,-(length(q-o2)-1.08+z*.10));vec3 hc=mix(C1*(.42+.16*z),C2*(.80+.15*z),smoothstep(.75,-.75,q.y+.2*z));hc*=.72+.45*smoothstep(-.10,.02,st);f=mix(f,hc*(.8+.5*B),smoothstep(.012,-.012,st)*smoothstep(1.02,.93,r));}
  
  c=mix(c,f,inn);c+=mix(C1,mix(C2,vec3(1.),.15),smoothstep(-.8,1.1,q.y+q.x*.4))*smoothstep(.052,.034,abs(d+.03))*(1.05+.8*B);
  float ca=smoothstep(.030,.018,abs(r-.82))*smoothstep(-2.42,-2.36,a)*smoothstep(-1.72,-1.78,a);c+=C3*ca*(.9+.6*H);
  c+=mix(C2,C3,.4)*star(p*16.,.12*D,H*D)*smoothstep(.12,.5,d*s)*.9;return c;}`,
  eclipse: `
vec3 scene(vec2 uv,vec2 p){
  float r=length(p),a=atan(p.y,p.x),R0=.235*(1.+.025*B);vec3 c=BG*.4;vec2 u=p/max(r,.001);
  float x=max(r-R0,0.);
  float n=fbm(u*1.9+vec2(P*.05,-r*2.1+P*.10)),n2=fbm(u*5.2+vec2(-P*.06,r*3.4-P*.16)),b=band(abs(atan(p.x,p.y))/3.1416*.85);
  float ray=pow(n,1.6)*1.5+.8*pow(n2,3.);float reach=.085+.13*B+.11*b*I;
  float cor=exp(-x/(reach*(.55+1.5*n)))*(.30+1.35*ray);
  vec3 q=mix(vec3(1.,.93,1.),C2,smoothstep(0.,.028,x));q=mix(q,C1,smoothstep(.02,.17,x));
  c+=q*cor*(.55+.80*B+.30*V)*I;
  float st=pow(max(0.,ns(vec2(a*7.+P*.03,2.))*ns(vec2(a*19.-P*.05,8.))),2.2);c+=mix(C1,C2,.4)*st*exp(-x*3.4)*(.8+2.2*M)*I;
  c+=C1*.10*exp(-x*2.2)*I;
  float da=.85+P*.016;vec2 dp=vec2(cos(da),sin(da))*R0;float dd=length(p-dp);c+=(vec3(1.)*.0020/(dd*dd+.0009)+mix(C3,vec3(1.),.2)*.011/(dd+.012))*(.32+.85*K+.45*B)*smoothstep(R0-.012,R0+.002,r)*I;
  vec2 k=(p-dp)*rot(-da);c+=mix(C3,C2,.4)*exp(-abs(k.y)*150.)*exp(-abs(k.x)*3.6)*(.12+.8*H)*smoothstep(R0-.004,R0+.004,r);
  float disc=smoothstep(R0+.0015,R0-.0015,r);c=mix(c,BG*.16+C1*.03*fbm(p*9.),disc);c+=q*smoothstep(.0045,0.,abs(r-R0))*(.55+.7*B)*I;
  for(int i=0;i<4;i++){float z=float(i),t=fract(P*.05+z*.25);vec2 g=vec2(a*8.+z*5.,(r-t*.8)*9.+z*3.);c+=mix(C2,C3,.35)*star(g,.16*D,H*D)*exp(-x*3.2)*smoothstep(0.,.04,x)*(1.-t);}
  c+=vec3(.8,.75,1.)*star(p*15.+4.,.13*D,H*D*.6)*smoothstep(.12,.42,x);return c;}`,
  /* Exclusif à MA VAGUE : une mer nocturne dont chaque crête suit une bande du spectre, sous une lune à oreilles. */
  sea: `
float crest(float x,float z,float k){float b=band(abs(fract(x*.05+z*.03)*2.-1.)*.7);return (ns(vec2(x*.55+P*.16*k,z*.9))-.5)*.34+(ns(vec2(x*1.7-P*.22,z*1.7))-.5)*(.12+.20*M)+sin(x*.9+P*.35+z*.6)*(.05+.17*B)+b*.16;}
vec3 scene(vec2 uv,vec2 p){
  float asp=R.x/R.y,hz=.055;vec2 mo=vec2(asp*.5-min(.62,asp*.24),hz+.205);float s=.128*(1.+.03*B);vec2 q=(p-mo)/s;float d=cat(q,.3+K*.9);
  vec3 c=mix(BG*1.25+C1*.075,BG*.35,smoothstep(hz,.5,p.y));
  float hal=exp(-max(d,0.)*(.95-.35*B));c+=mix(C1,C2,.35)*hal*(.42+.55*B)*I;c+=vec3(.8,.78,1.)*star(p*15.,.17*D,H*D)*smoothstep(hz,.25,p.y)*(1.-hal);
  float cl=fbm(vec2(p.x*1.5-P*.03,p.y*6.));c+=mix(C1,C2,.4)*smoothstep(.48,.8,cl)*.20*exp(-abs(p.y-hz-.06)*7.)*(.6+B);
  vec3 moon=mix(C1,mix(C2,vec3(1.),.35),smoothstep(-.9,1.,q.y+.35*q.x))*1.15;moon*=.80+.20*fbm(q*2.2+3.);float sh=length(q-vec2(.42,.30))-.93;moon*=mix(.16,1.,smoothstep(-.10,.30,sh));
  c=mix(c,moon*(1.+.3*B),smoothstep(.02,-.02,d));c+=mix(C2,vec3(1.),.3)*smoothstep(.055,0.,abs(d))*(.45+.5*K);
  if(p.y<hz+.09){float px=1.4/R.y;
    for(int i=0;i<26;i++){float t=float(i)/25.,z=1./(.05+.95*pow(t,1.45)),y0=hz-.60/z*.98+.012;float x=(p.x)*z*.62+float(i)*.37;
      float am=.24/z,y=y0+crest(x,float(i),1.)*am*1.5;float dy=p.y-y;float under=smoothstep(px,-px,dy);
      c=mix(c,mix(BG*.62,BG*.22,t),under*.80);
      float gl=exp(-pow((p.x-mo.x+ (crest(x*1.9,float(i)+9.,1.))*.35*t)*(5.4-3.4*t),2.));
      float w=px*(.55+1.5*t),ln=w/(abs(dy)+w*.55);vec3 l=mix(mix(C1,C2,.5+.5*sin(x*.6+float(i))),C3,gl*.55+.25*band(abs(fract(x*.04)*2.-1.)*.8)*H);
      c+=l*pow(ln,1.7)*(.10+.24*t+gl*(.55+.7*B)+.35*V*(1.-t*.5))*I*smoothstep(0.,.08,t+.02)*.75;
      vec2 sg=vec2(p.x*z*26.+float(i)*3.,floor(P*2.+float(i)*.37));float sp=h21(vec2(floor(sg.x),sg.y));c+=mix(C3,vec3(1.),.5)*step(.93,sp)*smoothstep(.5,.0,abs(fract(sg.x)-.5))*exp(-abs(dy)*(1300.-1050.*t))*gl*(.35+1.6*H)*D;}
  }
  return c;}`,
  /* Fond d'ambiance : quelques nappes lentes, calculées en très basse définition. */
  mist: `
vec3 scene(vec2 uv,vec2 p){vec2 q=p*.9;float a=ns(q*1.3+vec2(P*.06,3.)),b=ns(q*1.7+vec2(7.,-P*.05)+a);vec3 c=BG*.62;
  c+=C1*pow(smoothstep(.35,1.,a),1.6)*(.30+.16*B)*I;c+=C2*pow(smoothstep(.42,1.,b),2.)*(.26+.20*B)*I;c+=C3*pow(smoothstep(.62,1.,a*b*2.2),2.)*.07*I;
  return c*mix(1.,.55,smoothstep(.0,1.2,length(p)));}`,
};
export const VERT = `#version 300 es
void main(){vec2 v=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(v*2.-1.,0.,1.);}`;
export const frag = (id: ShaderId): string => HEAD + S[id] + TAIL;
