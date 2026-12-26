import * as THREE from 'three';

export interface SharedUniforms { uSpot: { value: THREE.Vector3 }; uSpotOn: { value: number }; uSpotRadius: { value: number } }

/** Physically based bone / tissue with baked AO (vertex colour), fine tonal variation and the inspection spotlight. */
export function anatomyMaterial(shared: SharedUniforms, roughness: number, soft = 0) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness, metalness: 0, envMapIntensity: 0.34 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, shared, { uSoft: { value: soft } });
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vObj; varying vec3 vWorld;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvObj = position; vWorld = (modelMatrix * vec4(position,1.)).xyz;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vObj; varying vec3 vWorld; uniform vec3 uSpot; uniform float uSpotOn; uniform float uSpotRadius; uniform float uSoft;
        float nlHash(vec3 p){ return fract(sin(dot(p, vec3(127.1,311.7,74.7)))*43758.5453); }
        float nlNoise(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
          return mix(mix(mix(nlHash(i),nlHash(i+vec3(1,0,0)),f.x), mix(nlHash(i+vec3(0,1,0)),nlHash(i+vec3(1,1,0)),f.x), f.y),
                     mix(mix(nlHash(i+vec3(0,0,1)),nlHash(i+vec3(1,0,1)),f.x), mix(nlHash(i+vec3(0,1,1)),nlHash(i+vec3(1,1,1)),f.x), f.y), f.z); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float nlN = nlNoise(vObj*.22)*.65 + nlNoise(vObj*1.3)*.35;
        diffuseColor.rgb *= .86 + .28*nlN;
        diffuseColor.rgb *= mix(vec3(1.), vColor.rgb, .45);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor + (nlN-.5)*.35, .25, 1.);')
      .replace('#include <opaque_fragment>', `if (uSpotOn > .5) { float k = smoothstep(uSpotRadius*.55, uSpotRadius, distance(vWorld,uSpot)); outgoingLight *= mix(1.25, .16, k); }
        float nlRim = pow(1. - clamp(abs(dot(normal, normalize(vViewPosition))), 0., 1.), 3.);
        outgoingLight += diffuseColor.rgb * vec3(.22,.5,.65) * nlRim * .55;
        // wrap-light approximation of light scattering in soft tissue (artistic, not physical)
        outgoingLight += diffuseColor.rgb * vec3(.20,.05,.03) * uSoft * (.35 + nlRim);
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'nl-anatomy';
  return m;
}

const clipVert = `#include <clipping_planes_pars_vertex>
varying vec3 vN; varying vec3 vV;
void main(){ vec4 mvPosition = modelViewMatrix*vec4(position,1.); vN = normalize(normalMatrix*normal); vV = -mvPosition.xyz;
  gl_Position = projectionMatrix*mvPosition; #include <clipping_planes_vertex>
}`.replace('gl_Position = projectionMatrix*mvPosition; #include <clipping_planes_vertex>', 'gl_Position = projectionMatrix*mvPosition;\n#include <clipping_planes_vertex>');

export function holoMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color('#00e5ff') }, uOpacity: { value: 1 } },
    vertexShader: clipVert,
    fragmentShader: `#include <clipping_planes_pars_fragment>
      uniform vec3 uColor; uniform float uOpacity; varying vec3 vN; varying vec3 vV;
      void main(){
        #include <clipping_planes_fragment>
        float f = pow(1.-abs(dot(normalize(vN), normalize(vV))), 1.7);
        gl_FragColor = vec4(uColor*(.12+f*.85)*uOpacity, 1.);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, clipping: true,
  });
}

/** Writes signed view distance x density. Summed over front and back faces this yields path length through tissue. */
export function thicknessMaterial(density: number) {
  return new THREE.ShaderMaterial({
    uniforms: { uDensity: { value: density } },
    vertexShader: clipVert,
    fragmentShader: `#include <clipping_planes_pars_fragment>
      uniform float uDensity; varying vec3 vN; varying vec3 vV;
      void main(){
        #include <clipping_planes_fragment>
        float s = gl_FrontFacing ? -1. : 1.;
        float edge = pow(1.-abs(dot(normalize(vN), normalize(vV))), 3.);
        gl_FragColor = vec4(s*length(vV)*uDensity, edge*.12*min(uDensity,1.), 0., 1.);
      }`,
    side: THREE.DoubleSide, depthTest: false, depthWrite: false, transparent: true, clipping: true,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor,
  });
}

export function xrayResolveMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { tThick: { value: null as THREE.Texture | null } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }',
    fragmentShader: `uniform sampler2D tThick; varying vec2 vUv;
      void main(){ vec4 t = texture2D(tThick, vUv); float a = 1.-exp(-max(t.r,0.)*.42); float i = clamp(a + min(t.g,.5)*.35, 0., 1.);
        gl_FragColor = vec4(mix(vec3(.25,.45,.6), vec3(.93,.98,1.), i)*i, smoothstep(0.,.12,i)*.96); }`,
    transparent: true, depthTest: false, depthWrite: false, blending: THREE.NormalBlending, premultipliedAlpha: true,
  });
}

export function outlineMaterial(color: string) {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) } },
    vertexShader: clipVert.replace('vec4(position,1.)', 'vec4(position + normal*0.9,1.)'),
    fragmentShader: `#include <clipping_planes_pars_fragment>
      uniform vec3 uColor;
      void main(){
        #include <clipping_planes_fragment>
        gl_FragColor = vec4(uColor, .9); }`,
    side: THREE.BackSide, transparent: true, depthWrite: false, clipping: true,
  });
}

/** Cross-section: nearest-neighbour sampling of the label volume, registered by its NIfTI affine. */
export function capMaterial() {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: {
      uLabels: { value: null as THREE.Data3DTexture | null }, uPalette: { value: null as THREE.DataTexture | null },
      uModelToVoxel: { value: new THREE.Matrix4() }, uBrainInv: { value: new THREE.Matrix4() }, uDims: { value: new THREE.Vector3(1, 1, 1) },
      uPlane: { value: new THREE.Matrix4() }, uBones: { value: 1 },
    },
    vertexShader: `uniform mat4 uPlane; out vec3 vModel;
      void main(){ vModel = (uPlane*vec4(position,1.)).xyz; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `precision highp float; precision highp sampler3D;
      uniform sampler3D uLabels; uniform sampler2D uPalette; uniform mat4 uModelToVoxel; uniform mat4 uBrainInv; uniform vec3 uDims; uniform float uBones;
      in vec3 vModel; out vec4 outColor;
      // Categorical quadratic B-spline: each of the 27 neighbouring voxels votes for its label with a smooth weight.
      // Removes the voxel staircase while a one-voxel sheet (thin bone) still wins at its own centre.
      // Only labels present in the neighbourhood can appear.
      vec4 look(vec3 p, out float brain){
        vec3 v = (uModelToVoxel*vec4(p,1.)).xyz; brain = 0.;
        if (any(lessThan(v, vec3(-.5))) || any(greaterThan(v, uDims - .5))) return vec4(0.);
        ivec3 mid = ivec3(floor(v + .5)), top = ivec3(uDims) - 1; vec3 d = v - vec3(mid);
        vec3 wm = .5*(.5 - d)*(.5 - d), w0 = .75 - d*d, wp = .5*(.5 + d)*(.5 + d);
        int ids[5]; float w[5]; int n = 0;
        for (int i = 0; i < 27; i++) {
          ivec3 o = ivec3(i % 3, (i / 3) % 3, i / 9);
          int id = int(texelFetch(uLabels, clamp(mid + o - 1, ivec3(0), top), 0).r*255. + .5);
          float k = (o.x == 0 ? wm.x : o.x == 1 ? w0.x : wp.x) * (o.y == 0 ? wm.y : o.y == 1 ? w0.y : wp.y) * (o.z == 0 ? wm.z : o.z == 1 ? w0.z : wp.z);
          bool found = false;
          for (int j = 0; j < n; j++) if (ids[j] == id) { w[j] += k; found = true; }
          if (!found && n < 5) { ids[n] = id; w[n] = k; n++; }
        }
        int best = 0; float bw = 0., second = 0.;
        for (int j = 0; j < n; j++) { if (w[j] > bw) { second = bw; bw = w[j]; best = ids[j]; } else second = max(second, w[j]); }
        if (best == 0) return vec4(0.);
        brain = texelFetch(uPalette, ivec2(best,1), 0).r;
        vec4 c = texelFetch(uPalette, ivec2(best,0), 0);
        c.rgb *= mix(.68, 1., smoothstep(.02, .2, bw - second)); // thin dark contour between structures
        return c;
      }
      void main(){
        float isBrain; vec4 c = look((uBrainInv*vec4(vModel,1.)).xyz, isBrain);
        if (c.a < .5 || isBrain < .5) { c = look(vModel, isBrain); if (isBrain > .5 || uBones < .5) c.a = 0.; }
        if (c.a < .5) discard;
        outColor = vec4(c.rgb, 1.);
      }`,
    side: THREE.DoubleSide,
  });
}
