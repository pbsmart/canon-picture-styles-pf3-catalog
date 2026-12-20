/**
 * Canon Picture Styles Suite - WebGL 2.0 Realtime LUT Engine & Client RAW Parser
 * Adapted for the interactive visual catalog of Canon presets (.pf3 / .pf2 / .cube / Hald).
 * 
 * Capabilities:
 * 1. Hardware trilinear interpolation (sampler3D) on GPU (< 0.2 ms per frame).
 * 2. Offscreen rendering to transfer color grading to 550 2D card canvases without exhausting WebGL contexts.
 * 3. High-resolution interactive mode with 60 fps A/B split curtain and intensity slider.
 * 4. Client-side extractor for Canon RAWs (.CR3 / .CR2 / .CRW) and standard formats (JPG / PNG / WebP) in < 20 ms.
 */

class LutEngine {
    constructor(canvas = null) {
        // Create offscreen canvas if none is provided
        this.canvas = canvas || document.createElement('canvas');
        this.gl = this.canvas.getContext('webgl2', {
            alpha: false,
            antialias: false,
            preserveDrawingBuffer: true,
            powerPreference: 'high-performance'
        });

        if (!this.gl) {
            console.error('[LutEngine] WebGL 2.0 is not supported in this browser/environment.');
            this.isSupported = false;
            return;
        }

        this.isSupported = true;
        this.program = null;
        this.imageTexture = null;
        this.identityLutTexture = null;
        this.currentLutTexture = null;
        this.currentLutPath = null;
        this.lutCache = new Map(); // lutPath -> WebGLTexture

        this.locations = {};
        this.intensity = 1.0;
        this.adjustments = [0, 0, 0];
        this.extraAdjustments = {};
        this.denoise = { color: 0, luma: 0 };
        this.sourceRegion = [0, 0, 1, 1];
        // Capture the registered modules for this program; later registrations
        // cannot change the interface of an already linked program.
        this.shaderModules = [window.PhotoPortraitShader, window.PhotoTonalShader, window.PhotoMaskShader].filter(Boolean);
        this.splitPos = 0.5;
        this.splitEnabled = false;
        this.currentImage = null;

        this._initShaders();
        if (this.program) this._initBuffers();
        else this.isSupported = false;
    }

    _initShaders() {
        const gl = this.gl;

        const vsSource = `#version 300 es
        in vec2 a_position;
        in vec2 a_texCoord;
        out vec2 v_texCoord;
        void main() {
            gl_Position = vec4(a_position, 0.0, 1.0);
            v_texCoord = a_texCoord;
        }`;

        const fsSource = `#version 300 es
        precision highp float;
        precision highp sampler3D;

        uniform sampler2D u_image;
        uniform sampler3D u_lut;
        uniform float u_intensity;
        uniform vec3 u_adjustments;
        uniform vec4 u_tone; // highlights, shadows, whites, blacks
        uniform vec3 u_color; // tint, saturation, vibrance
        uniform vec4 u_effects; // dehaze, vignette, grain, clarity
        uniform float u_sharpness;
        uniform vec2 u_denoise; // color, luminance
        uniform vec4 u_source_region; // top-left u/v and width/height of cropped source texture
        uniform float u_split;
        uniform int u_split_enabled;
        uniform int u_show_before;

        ${this.shaderModules.map(module => module.declarations || "").join("\n")}
        in vec2 v_texCoord;
        out vec4 fragColor;

        vec2 photoSourceUV() {
            return u_source_region.xy + v_texCoord * u_source_region.zw;
        }

        vec2 photoTextureSize() {
            return vec2(textureSize(u_image, 0)) / u_source_region.zw;
        }

        float luma(vec3 v) { return dot(v, vec3(0.2126, 0.7152, 0.0722)); }

        // Project chroma into the display gamut without moving the chosen luma.
        vec3 denoiseGamut(float y, vec3 c) {
            float greatest = max(c.r, max(c.g, c.b));
            float least = min(c.r, min(c.g, c.b));
            float f = min(1.0, min((1.0 - y) / max(greatest, 1e-5), y / max(-least, 1e-5)));
            return y + c * f;
        }

        float denoiseChromaDistance(vec3 a, vec3 b) {
            vec3 d = abs(a - b);
            return max(d.r, max(d.g, d.b));
        }

        vec3 denoiseSource(vec4 base) {
            vec2 px = 1.0 / vec2(textureSize(u_image, 0));
            float y0 = luma(base.rgb);
            vec3 c0 = base.rgb - y0;
            float sumY = y0;
            vec3 sumC = c0;
            float wy = 1.0, wc = 1.0;
            float neighborY = 0.0, count = 0.0, minY = 1.0, maxY = 0.0;
            vec3 neighborC = vec3(0.0), minC = vec3(1.0), maxC = vec3(-1.0);
            // The two range kernels are independent. Luma also looks at chroma edges,
            // and chroma rejects near-isoluminant seams using its own range gate.
            float sigmaY = 0.024 + 0.078 * u_denoise.y;
            float sigmaC = 0.028 + 0.102 * u_denoise.x;
            for (int iy = -1; iy <= 1; ++iy) {
                for (int ix = -1; ix <= 1; ++ix) {
                    if (ix == 0 && iy == 0) continue;
                    vec4 candidate = texture(u_image, v_texCoord + vec2(float(ix), float(iy)) * px);
                    float y = luma(candidate.rgb);
                    vec3 c = candidate.rgb - y;
                    float alphaWeight = 1.0 - smoothstep(0.02, 0.20, abs(candidate.a - base.a));
                    float shape = (ix == 0 || iy == 0 ? 1.0 : 0.71) * alphaWeight;
                    float yd = abs(y - y0), cd = denoiseChromaDistance(c, c0);
                    if (u_denoise.y > 0.0) {
                        float yRange = yd / sigmaY, cRange = cd / 0.13;
                        float w = shape * exp2(-2.0 * (yRange * yRange + cRange * cRange));
                        sumY += w * y;
                        wy += w;
                    }
                    if (u_denoise.x > 0.0) {
                        float yRange = yd / 0.13, cRange = cd / sigmaC;
                        float w = shape * exp2(-2.0 * (yRange * yRange + cRange * cRange));
                        sumC += w * c;
                        wc += w;
                    }
                    if (alphaWeight > 0.99) {
                        neighborY += y; neighborC += c; count += 1.0;
                        minY = min(minY, y); maxY = max(maxY, y);
                        minC = min(minC, c); maxC = max(maxC, c);
                    }
                }
            }
            float filteredY = sumY / wy;
            vec3 filteredC = sumC / wc;
            // A strong isolated impulse can otherwise reject every neighbor.
            // A quorum of agreeing neighbors is required; never use this at a seam.
            if (count >= 8.0 && maxY - minY < 0.065 &&
                    denoiseChromaDistance(maxC, minC) < 0.080) {
                float meanY = neighborY / count;
                vec3 meanC = neighborC / count;
                if (abs(meanY - y0) > 0.16) {
                    filteredY = mix(filteredY, meanY, 0.72 * u_denoise.y);
                }
                if (denoiseChromaDistance(c0, meanC) > 0.16) {
                    filteredC = mix(filteredC, meanC, 0.72 * u_denoise.x);
                }
            }
            return denoiseGamut(mix(y0, filteredY, u_denoise.y), mix(c0, filteredC, u_denoise.x));
        }

        // Move towards the proper display endpoint rather than clipping RGB channels.
        vec3 shiftLuma(vec3 rgb, float y, float delta) {
            float headroom = delta > 0.0 ? 1.0 - y : y;
            return mix(rgb, delta > 0.0 ? vec3(1.0) : vec3(0.0),
                min(1.0, abs(delta) / max(headroom, 0.001)));
        }

        float localDetail(float center, vec2 radius) {
            float blur =
                luma(texture(u_image, v_texCoord + vec2(radius.x, 0.0)).rgb) +
                luma(texture(u_image, v_texCoord - vec2(radius.x, 0.0)).rgb) +
                luma(texture(u_image, v_texCoord + vec2(0.0, radius.y)).rgb) +
                luma(texture(u_image, v_texCoord - vec2(0.0, radius.y)).rgb);
            return center - blur * 0.25;
        }

        float grainNoise(vec2 uv) {
            // Scale the deterministic pattern by the shorter photo edge, not the viewport.
            vec2 dimensions = photoTextureSize();
            vec2 cell = floor(uv * (dimensions / min(dimensions.x, dimensions.y)) * 640.0);
            vec3 q = fract(vec3(cell.xyx) * 0.1031);
            q += dot(q, q.yzx + 33.33);
            return fract((q.x + q.y) * q.z) - 0.5;
        }

        vec3 applyExtra(vec3 rgb, vec3 original) {
            if (any(notEqual(u_tone, vec4(0.0)))) {
                float y = luma(rgb);
                float high = smoothstep(0.48, 0.88, y) * (1.0 - 0.48 * smoothstep(0.82, 1.0, y));
                float shadow = (1.0 - smoothstep(0.10, 0.57, y)) * smoothstep(0.0, 0.14, y);
                float white = smoothstep(0.72, 1.0, y);
                float black = 1.0 - smoothstep(0.0, 0.28, y);
                rgb = shiftLuma(rgb, y, dot(u_tone, vec4(high * 0.20, shadow * 0.19, white * 0.16, black * 0.12)));
            }
            if (any(notEqual(u_color, vec3(0.0)))) {
                rgb = clamp(rgb * exp2(u_color.x * vec3(0.21, -0.33, 0.21)), 0.0, 1.0);
                float chroma = max(max(rgb.r, rgb.g), rgb.b) - min(min(rgb.r, rgb.g), rgb.b);
                float factor = max(0.0, (1.0 + u_color.y) * (1.0 + u_color.z * (1.0 - chroma) * 0.85));
                rgb = clamp(mix(vec3(luma(rgb)), rgb, factor), 0.0, 1.0);
            }
            if (u_effects.x != 0.0) {
                // Approximate a display-image veil correction, not scene depth recovery.
                float y = luma(rgb);
                rgb = shiftLuma(rgb, y, u_effects.x * (-0.12 + 0.16 * y) * (1.0 - 0.7 * y));
                rgb = clamp(mix(vec3(luma(rgb)), rgb, 1.0 + 0.23 * u_effects.x), 0.0, 1.0);
            }
            if (u_effects.w != 0.0 || u_sharpness > 0.0) {
                vec2 size = vec2(textureSize(u_image, 0));
                vec2 px = 1.0 / size;
                vec2 photoSize = photoTextureSize();
                vec2 ratio = min(photoSize.x, photoSize.y) / size;
                float y = luma(original);
                float detail = 0.0;
                if (u_effects.w != 0.0) {
                    float midtones = 1.0 - abs(2.0 * y - 1.0);
                    detail += clamp(localDetail(y, max(px, ratio * 0.007)), -0.18, 0.18) *
                        u_effects.w * (0.25 + 0.65 * midtones);
                }
                if (u_sharpness > 0.0) {
                    float edge = localDetail(y, max(px, ratio * 0.0012));
                    detail += clamp(edge, -0.13, 0.13) * u_sharpness * smoothstep(0.006, 0.045, abs(edge));
                }
                rgb = shiftLuma(rgb, luma(rgb), detail);
            }
            if (u_effects.y != 0.0) {
                // Negative darkens the corners; positive brightens the corners.
                vec2 dimensions = photoTextureSize();
                // Aspect-weighted distances are measured against the original frame.
                vec2 shape = dimensions / max(dimensions.x, dimensions.y);
                float edge = smoothstep(0.32, 1.0, length((photoSourceUV() - 0.5) * shape) / length(0.5 * shape));
                rgb = mix(rgb, u_effects.y > 0.0 ? vec3(1.0) : vec3(0.0), abs(u_effects.y) * edge * 0.66);
            }
            if (u_effects.z > 0.0) {
                float y = luma(rgb);
                float midtoneWeight = 0.32 + 0.68 * (1.0 - abs(2.0 * y - 1.0));
                rgb += vec3(grainNoise(photoSourceUV()) * u_effects.z * midtoneWeight * 0.19);
            }
            return clamp(rgb, 0.0, 1.0);
        }

        ${this.shaderModules.map(module => module.functions || "").join("\n")}

        void main() {
            vec4 baseColor = texture(u_image, v_texCoord);
            if (u_show_before == 1 || (u_split_enabled == 1 && v_texCoord.x < u_split)) {
                fragColor = baseColor;
                return;
            }

            vec3 sourceColor = baseColor.rgb;
            if (any(greaterThan(u_denoise, vec2(0.0)))) sourceColor = denoiseSource(baseColor);
            ${this.shaderModules.map(module => module.applySourceGLSL || "").join("\n")}

            // Precise mapping to the center of the 33x33x33 volume cells
            float lutSize = 33.0;
            vec3 lutCoord = (sourceColor * (lutSize - 1.0) + 0.5) / lutSize;
            vec3 gradedColor = texture(u_lut, lutCoord).rgb;

            vec3 result = mix(sourceColor, gradedColor, u_intensity);
            if (any(notEqual(u_adjustments, vec3(0.0)))) {
                // Convert to linear-light for exposure, then adjust warmth and contrast.
                vec3 linearColor = mix(result / 12.92,
                    pow((result + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), result));
                linearColor *= exp2(u_adjustments.x);
                linearColor *= exp2(vec3(u_adjustments.y * 0.55, 0.0, -u_adjustments.y * 0.55));
                result = mix(linearColor * 12.92,
                    1.055 * pow(linearColor, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), linearColor));
                result = clamp((result - 0.5) * (1.0 + u_adjustments.z * 0.7) + 0.5, 0.0, 1.0);
            }

            if (any(notEqual(u_tone, vec4(0.0))) || any(notEqual(u_color, vec3(0.0))) ||
                any(notEqual(u_effects, vec4(0.0))) || u_sharpness > 0.0) {
                result = applyExtra(result, sourceColor);
            }
            ${this.shaderModules.map(module => module.applyGLSL || "").join("\n")}
            fragColor = u_split_enabled == 1 && abs(v_texCoord.x - u_split) < 0.002
                ? vec4(1.0) : vec4(result, baseColor.a);
        }`;

        const vs = this._compileShader(gl.VERTEX_SHADER, vsSource);
        const fs = this._compileShader(gl.FRAGMENT_SHADER, fsSource);
        if (!vs || !fs) {
            if (vs) gl.deleteShader(vs);
            if (fs) gl.deleteShader(fs);
            return;
        }

        const prog = gl.createProgram();
        gl.attachShader(prog, vs);
        gl.attachShader(prog, fs);
        gl.linkProgram(prog);
        gl.deleteShader(vs);
        gl.deleteShader(fs);

        if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
            console.error('[LutEngine] Error linking shaders:', gl.getProgramInfoLog(prog));
            gl.deleteProgram(prog);
            return;
        }

        this.program = prog;
        this.locations = {
            a_position: gl.getAttribLocation(prog, 'a_position'),
            a_texCoord: gl.getAttribLocation(prog, 'a_texCoord'),
            u_image: gl.getUniformLocation(prog, 'u_image'),
            u_lut: gl.getUniformLocation(prog, 'u_lut'),
            u_intensity: gl.getUniformLocation(prog, 'u_intensity'),
            u_adjustments: gl.getUniformLocation(prog, 'u_adjustments'),
            u_tone: gl.getUniformLocation(prog, 'u_tone'),
            u_color: gl.getUniformLocation(prog, 'u_color'),
            u_effects: gl.getUniformLocation(prog, 'u_effects'),
            u_sharpness: gl.getUniformLocation(prog, 'u_sharpness'),
            u_denoise: gl.getUniformLocation(prog, 'u_denoise'),
            u_source_region: gl.getUniformLocation(prog, 'u_source_region'),
            u_split: gl.getUniformLocation(prog, 'u_split'),
            u_split_enabled: gl.getUniformLocation(prog, 'u_split_enabled'),
            u_show_before: gl.getUniformLocation(prog, 'u_show_before')
        };
        for (const module of this.shaderModules) module.setup?.(this);
    }

    _uploadAdjustments() {
        const gl = this.gl, locations = this.locations;
        const values = this.extraAdjustments || {};
        const value = (name, min = -1) => Number.isFinite(values[name])
            ? Math.max(min, Math.min(1, values[name])) : 0;
        gl.uniform3fv(locations.u_adjustments, this.adjustments);
        gl.uniform4f(locations.u_tone, value('highlights'), value('shadows'), value('whites'), value('blacks'));
        gl.uniform3f(locations.u_color, value('tint'), value('saturation'), value('vibrance'));
        gl.uniform4f(locations.u_effects, value('dehaze'), value('vignette'), value('grain', 0), value('clarity'));
        gl.uniform1f(locations.u_sharpness, value('sharpness', 0));
        const denoise = this.denoise || {};
        const amount = n => Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0;
        gl.uniform2f(locations.u_denoise, amount(denoise.color), amount(denoise.luma));
        const region = this.sourceRegion;
        if (region?.length === 4 && Array.from(region).every(Number.isFinite) && region[2] > 0 && region[3] > 0) {
            gl.uniform4f(locations.u_source_region, region[0], region[1], region[2], region[3]);
        } else {
            gl.uniform4f(locations.u_source_region, 0, 0, 1, 1);
        }
        for (const module of this.shaderModules) module.upload?.(this);
    }

    _compileShader(type, source) {
        const gl = this.gl;
        const shader = gl.createShader(type);
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
            console.error('[LutEngine] Error compiling shader:', gl.getShaderInfoLog(shader));
            gl.deleteShader(shader);
            return null;
        }
        return shader;
    }

    _initBuffers() {
        const gl = this.gl;
        const quadVertices = new Float32Array([
            -1.0, -1.0,   0.0, 1.0,
             1.0, -1.0,   1.0, 1.0,
            -1.0,  1.0,   0.0, 0.0,
            -1.0,  1.0,   0.0, 0.0,
             1.0, -1.0,   1.0, 1.0,
             1.0,  1.0,   1.0, 0.0
        ]);

        this.vao = gl.createVertexArray();
        gl.bindVertexArray(this.vao);

        const vbo = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
        gl.bufferData(gl.ARRAY_BUFFER, quadVertices, gl.STATIC_DRAW);

        gl.enableVertexAttribArray(this.locations.a_position);
        gl.vertexAttribPointer(this.locations.a_position, 2, gl.FLOAT, false, 16, 0);

        gl.enableVertexAttribArray(this.locations.a_texCoord);
        gl.vertexAttribPointer(this.locations.a_texCoord, 2, gl.FLOAT, false, 16, 8);

        gl.bindVertexArray(null);

        this.identityLutTexture = this._createIdentityLut();
        this.currentLutTexture = this.identityLutTexture;
    }

    _createIdentityLut() {
        const size = 33;
        const data = new Uint8Array(size * size * size * 3);
        let ptr = 0;
        for (let b = 0; b < size; b++) {
            for (let g = 0; g < size; g++) {
                for (let r = 0; r < size; r++) {
                    data[ptr++] = Math.round((r / 32.0) * 255);
                    data[ptr++] = Math.round((g / 32.0) * 255);
                    data[ptr++] = Math.round((b / 32.0) * 255);
                }
            }
        }
        return this._upload3DTexture(data, size);
    }

    _upload3DTexture(uint8Array, size = 33) {
        const gl = this.gl;
        const tex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_3D, tex);

        gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE);

        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
        gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGB8, size, size, size, 0, gl.RGB, gl.UNSIGNED_BYTE, uint8Array);
        gl.bindTexture(gl.TEXTURE_3D, null);
        return tex;
    }

    async getLutTexture(lutPath) {
        if (!this.isSupported) return this.identityLutTexture;
        if (this.lutCache.has(lutPath)) {
            return this.lutCache.get(lutPath);
        }

        try {
            const res = await fetch(lutPath);
            if (!res.ok) throw new Error(`HTTP ${res.status}: ${lutPath}`);
            const buf = await res.arrayBuffer();
            const u8 = new Uint8Array(buf);
            if (u8.length !== 33 ** 3 * 3) throw new Error("Invalid LUT size");
            const tex = this._upload3DTexture(u8, 33);
            this.lutCache.set(lutPath, tex);
            return tex;
        } catch (err) {
            console.warn(`[LutEngine] Identity fallback for ${lutPath}:`, err.message);
            return this.identityLutTexture;
        }
    }

    async loadLut(lutPath) {
        const tex = await this.getLutTexture(lutPath);
        this.currentLutTexture = tex;
        this.currentLutPath = lutPath;
        this.render();
        return tex;
    }

    setImage(imageSource) {
        if (!this.isSupported || !imageSource) return;
        this.currentImage = imageSource;

        const gl = this.gl;
        if (!this.imageTexture) {
            this.imageTexture = gl.createTexture();
        }

        gl.bindTexture(gl.TEXTURE_2D, this.imageTexture);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

        const imgWidth = imageSource.naturalWidth || imageSource.videoWidth || imageSource.width;
        const imgHeight = imageSource.naturalHeight || imageSource.videoHeight || imageSource.height;

        this.canvas.width = imgWidth;
        this.canvas.height = imgHeight;

        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, imageSource);
        gl.bindTexture(gl.TEXTURE_2D, null);

        this.render();
    }

    setIntensity(val) {
        this.intensity = Math.max(0.0, Math.min(1.0, val));
        this.render();
    }

    setSplit(pos, enabled = true) {
        this.splitPos = Math.max(0.0, Math.min(1.0, pos));
        this.splitEnabled = enabled;
        this.render();
    }

    render(options = {}) {
        if (!this.isSupported || !this.program || !this.currentImage) return;

        const gl = this.gl;
        gl.viewport(0, 0, this.canvas.width, this.canvas.height);
        gl.useProgram(this.program);

        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.imageTexture);
        gl.uniform1i(this.locations.u_image, 0);

        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_3D, this.currentLutTexture || this.identityLutTexture);
        gl.uniform1i(this.locations.u_lut, 1);

        gl.uniform1f(this.locations.u_intensity, options.intensity !== undefined ? options.intensity : this.intensity);
        this._uploadAdjustments();
        gl.uniform1f(this.locations.u_split, options.split !== undefined ? options.split : this.splitPos);
        gl.uniform1i(this.locations.u_split_enabled, (options.splitEnabled !== undefined ? options.splitEnabled : this.splitEnabled) ? 1 : 0);
        gl.uniform1i(this.locations.u_show_before, options.showBefore ? 1 : 0);

        gl.bindVertexArray(this.vao);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
        gl.bindVertexArray(null);
    }

    createImageTexture(imageSource) {
        if (!this.isSupported || !imageSource) return null;
        const gl = this.gl;
        const tex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, imageSource);
        gl.bindTexture(gl.TEXTURE_2D, null);
        return tex;
    }

    /**
     * Renders on the GPU using the offscreen WebGL canvas and transfers the result
     * to a target 2D canvas (e.g., a catalog card).
     */
    renderTo2DCanvas(target2DCanvas, lutTexture, options = {}) {
        if (!this.isSupported || !this.program) return false;

        const sourceTex = options.imageTexture || this.imageTexture;
        if (!sourceTex) return false;

        const gl = this.gl;
        const tw = target2DCanvas.width;
        const th = target2DCanvas.height;

        if (this.canvas.width !== tw || this.canvas.height !== th) {
            this.canvas.width = tw;
            this.canvas.height = th;
        }

        gl.viewport(0, 0, tw, th);
        gl.useProgram(this.program);

        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, sourceTex);
        gl.uniform1i(this.locations.u_image, 0);

        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_3D, lutTexture || this.identityLutTexture);
        gl.uniform1i(this.locations.u_lut, 1);

        gl.uniform1f(this.locations.u_intensity, options.intensity !== undefined ? options.intensity : this.intensity);
        this._uploadAdjustments();
        gl.uniform1f(this.locations.u_split, options.split !== undefined ? options.split : 0.5);
        gl.uniform1i(this.locations.u_split_enabled, options.splitEnabled ? 1 : 0);
        gl.uniform1i(this.locations.u_show_before, options.showBefore ? 1 : 0);

        gl.bindVertexArray(this.vao);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
        gl.bindVertexArray(null);

        const ctx2d = target2DCanvas.getContext('2d');
        if (ctx2d) {
            ctx2d.drawImage(this.canvas, 0, 0, tw, th);
            return true;
        }
        return false;
    }
}

/**
 * Ultra-fast (< 20 ms) embedded JPEG preview extractor for Canon RAWs (.CR3 / .CR2 / .CRW)
 * and universal decoder for JPG, PNG, and WebP.
 */
const RawPreviewExtractor = {
    async loadFile(file) {
        const ext = file.name.split('.').pop().toLowerCase();
        
        // Decode standard formats immediately
        if (['jpg', 'jpeg', 'png', 'webp'].includes(ext)) {
            const url = URL.createObjectURL(file);
            return {
                url,
                filename: file.name,
                isRaw: false,
                revoke: () => URL.revokeObjectURL(url)
            };
        }

        // Scan in-memory buffer for Canon RAWs (.CR3 / .CR2 / .CRW)
        if (['cr3', 'cr2', 'crw'].includes(ext)) {
            const buffer = await file.arrayBuffer();
            const jpegBlob = this.extractJpegFromBuffer(buffer);
            if (jpegBlob) {
                const url = URL.createObjectURL(jpegBlob);
                return {
                    url,
                    filename: file.name,
                    isRaw: true,
                    size: jpegBlob.size,
                    revoke: () => URL.revokeObjectURL(url)
                };
            }
        }

        throw new Error(`Unsupported file format or embedded JPEG preview not found in ${file.name}`);
    },

    extractJpegFromBuffer(arrayBuffer) {
        const bytes = new Uint8Array(arrayBuffer);
        const len = bytes.length;
        let pos = 0;
        let largestChunk = null;
        let maxSize = 0;

        // Fast scan for SOI (0xFF 0xD8 0xFF) and EOI (0xFF 0xD9) markers
        while (pos < len - 4) {
            if (bytes[pos] === 0xFF && bytes[pos + 1] === 0xD8 && bytes[pos + 2] === 0xFF) {
                const soi = pos;
                pos += 3;
                while (pos < len - 1) {
                    if (bytes[pos] === 0xFF && bytes[pos + 1] === 0xD9) {
                        const eoi = pos + 2;
                        const chunkSize = eoi - soi;
                        // Keep the highest-resolution preview (skip small thumbnails < 100 KB)
                        if (chunkSize > maxSize && chunkSize > 100000) {
                            maxSize = chunkSize;
                            largestChunk = bytes.subarray(soi, eoi);
                        }
                        pos = eoi;
                        break;
                    }
                    pos++;
                }
            } else {
                pos++;
            }
        }

        if (largestChunk) {
            return new Blob([largestChunk], { type: 'image/jpeg' });
        }
        return null;
    }
};

window.LutEngine = LutEngine;
window.RawPreviewExtractor = RawPreviewExtractor;
