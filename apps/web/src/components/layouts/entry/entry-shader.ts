/**
 * The mark as two solid blocks with the ipê light running in the channel between them, ray
 * marched in one fragment shader. `G` is how far apart the blocks stand, `L` the light, `F` and
 * `K` the strength and place of the breath along the channel, `P` the pointer.
 */
export const VERTEX = `#version 300 es
void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0.,1.);}`

export const FRAGMENT = `#version 300 es
precision highp float;out vec4 o;
uniform vec2 R,C,J,P;uniform float S,G,L,F,K,T,EL;uniform vec3 BG;uniform vec2 AL;uniform float AZ;
const float r=.7,H=7.;const vec3 IPE=vec3(1.,.43,.028);
float bx(vec2 p,vec2 a,vec2 b){vec2 d=abs(p-(a+b)*.5)-(b-a)*.5+r;return length(max(d,0.))+min(max(d.x,d.y),0.);}
float d2(vec2 p){vec2 q=vec2(p.x+16.,16.-p.y),a=q+G,z=q-G;return min(min(bx(a,vec2(4,4),vec2(18,14)),bx(a,vec2(4,4),vec2(10,28))),min(bx(z,vec2(14,18),vec2(28,28)),bx(z,vec2(22,4),vec2(28,28))));}
float map(vec3 p){vec2 w=vec2(d2(p.xy),abs(p.z-H*.5)-H*.5+r);return min(max(w.x,w.y),0.)+length(max(w,0.))-r;}
vec3 nor(vec3 p){vec2 e=vec2(.012,-.012);return normalize(e.xyy*map(p+e.xyy)+e.yyx*map(p+e.yyx)+e.yxy*map(p+e.yxy)+e.xxx*map(p+e.xxx));}
float hash(vec2 p){vec3 h=fract(p.xyx*vec3(.1031,.103,.0973));h+=dot(h,h.yzx+33.33);return fract((h.x+h.y)*h.z);}
/* the channel: (12,28) (12,16) (20,16) (20,4) */
vec2 canal(float u){u*=32.;return u<12.?vec2(-4.,-12.+u):u<20.?vec2(-4.+u-12.,0.):vec2(4.,u-20.);}
float seg(vec2 p,vec2 a,vec2 b){vec2 q=p-a,e=b-a;return length(q-e*clamp(dot(q,e)/dot(e,e),0.,1.));}
float eixo(vec2 p){return min(min(seg(p,vec2(-4,-11.4),vec2(-4,0)),seg(p,vec2(-4,0),vec2(4,0))),seg(p,vec2(4,0),vec2(4,11.4)));}
float forca(float u){return .62+1.5*F*exp(-pow((u-K)*5.2,2.));}
float sombra(vec3 p,vec3 l,float k,float j){float s=1.,t=.12+j*.25;for(int i=0;i<26;i++){float h=map(p+l*t);s=min(s,k*h/t);t+=clamp(h,.12,1.6);if(s<.004||p.z+l.z*t>H+.4)break;}s=clamp(s,0.,1.);return s*s*(3.-2.*s);}
float ve(vec3 p,vec3 l,float m){float t=.25;for(int i=0;i<9;i++){float h=map(p+l*t);if(h<.02)return 0.;t+=max(h,.2);if(t>m)break;}return 1.;}
vec3 brilho(vec3 p,vec3 n,float j){float s=0.;for(int i=0;i<12;i++){float u=(float(i)+j)/12.;vec3 q=vec3(canal(u),.7)-p;float d=dot(q,q);vec3 l=q/sqrt(d);float c=max(dot(n,l),0.);if(c>0.&&d<520.)s+=forca(u)*c/(d+2.2)*ve(p+n*.05,l,sqrt(d)-.8);}return IPE*s*3.1*L;}
vec3 amb(vec3 d,vec2 m,float e){/* a studio: a bright ceiling and a window of light that follows the pointer */
 float z=smoothstep(-.35,.9,d.z);vec3 c=mix(BG*.35,mix(vec3(1.),vec3(.030,.031,.034),e),z);
 vec2 q=d.xy/max(d.z,.08);vec2 b=abs(q-vec2(-.95+m.x*.9,.55+m.y*.5))-vec2(.34,1.15);float w=1.-smoothstep(0.,.55,length(max(b,0.))+min(max(b.x,b.y),0.)+.18);
 return c+w*mix(vec3(.55),vec3(1.05,1.02,.98),e)*step(0.,d.z);}
void main(){float e=T;vec2 fr=gl_FragCoord.xy+J;fr.y=R.y-fr.y;vec2 uv=(fr-C)/S;uv.y=-uv.y;float j=hash(gl_FragCoord.xy+J*91.7);
 float az=AZ+P.x*.075,el=EL-P.y*.05;vec3 f=vec3(sin(az)*cos(el),-cos(az)*cos(el),sin(el));vec3 ri=vec3(cos(az),sin(az),0.),up=cross(f,ri);
 const float D=95.;vec3 al=vec3(AL,H*.4),ro=al+f*D,rd=normalize(-f*D+ri*uv.x+up*uv.y);
 vec3 key=normalize(vec3(-.72+P.x*.45,.62+P.y*.35,1.05));
 float t=(ro.z-H-.02)/-rd.z,tf=ro.z/-rd.z;bool hit=false;vec3 p;for(int i=0;i<64;i++){p=ro+rd*t;float h=map(p);if(h<.004){hit=true;break;}t+=h*.95;if(t>tf)break;}
 vec3 c;if(hit){vec3 n=nor(p);float sh=sombra(p+n*.03,normalize(key+(vec3(hash(gl_FragCoord.yx+J*17.),hash(gl_FragCoord.xy*1.3+J*31.),.5)-.5)*.16),14.,j);
  float ao=1.;for(int i=1;i<5;i++){float h=float(i)*.55;ao-=(h-map(p+n*h))*.16/float(i);}ao=clamp(ao,0.,1.);float fundo=smoothstep(0.,H,p.z);
  float dl=max(dot(n,key),0.);vec3 h=reflect(rd,n);float fr0=mix(.045,.2,e),fz=fr0+(1.-fr0)*pow(1.-max(dot(n,-rd),0.),5.);
  vec3 alb=mix(vec3(.80,.805,.81),vec3(.016,.0165,.018),e);
  c=alb*(mix(vec3(.50,.505,.52),vec3(.5),e)*ao*(.55+.45*n.z)*mix(.45,1.,fundo)+dl*sh*mix(vec3(.62,.61,.59),vec3(1.9,1.85,1.78),e));
  c+=amb(h,P,e)*fz*mix(.5,1.,ao)*mix(.55,1.,e)*mix(.35,1.,fundo);c+=(alb+mix(.0,.05,e))*brilho(p,n,j)*mix(2.1,5.2,e);
 }else{p=ro+rd*tf;vec3 n=vec3(0,0,1);float m=length(p.xy);c=BG;if(m<46.){float sh=sombra(p,normalize(key+(vec3(hash(gl_FragCoord.yx+J*17.),hash(gl_FragCoord.xy*1.3+J*31.),.5)-.5)*.2),9.,j);
   float ao=1.;for(int i=1;i<5;i++){float h=float(i)*1.1;ao-=(h-min(h,map(p+n*h)))*.13/float(i);}
   c*=mix(1.,sh,mix(.30,.62,e))*clamp(ao,0.,1.);float dc=eixo(p.xy),den=1.-smoothstep(8.5,14.5,abs(p.y));
   vec3 b=brilho(p,n,j);c+=b*mix(.85,.42,e);float u=p.y<0.&&p.x<-2.?(p.y+12.)/32.:p.y>0.&&p.x>2.?(p.y+20.)/32.:(p.x+16.)/32.;
   float nuc=exp(-dc*dc*1.1)*den*L;c=mix(c,mix(vec3(1.,.50,.045),vec3(1.,.88,.56),clamp(forca(u)*.50+nuc*.30,0.,1.)),clamp(nuc*1.15,0.,1.));}}
 c=c/(1.+max(c-.9,0.)*.55);c=pow(clamp(c,0.,1.),vec3(1./2.2));c+=(j-.5)/200.;o=vec4(c,1.);}`
