/** @type {import('next').NextConfig} */
const path = require("path");

const nextConfig = {
  output: "standalone",
  typescript: {
    ignoreBuildErrors: true,
  },
  // Transpile MediaPipe and TensorFlow packages so Turbopack can resolve their
  // ESM exports correctly (they use CJS-style named exports inside ESM bundles).
  transpilePackages: [
    "@mediapipe/face_detection",
    "@mediapipe/camera_utils",
    "@tensorflow-models/face-detection",
    "@tensorflow-models/coco-ssd",
    "@tensorflow/tfjs",
    "@tensorflow/tfjs-core",
    "@tensorflow/tfjs-converter",
    "@tensorflow/tfjs-backend-webgl",
    "@tensorflow/tfjs-backend-cpu",
    "face-api.js",
  ],
  webpack: (config) => {
    // Force ALL packages that bundle their own @tensorflow/tfjs-core
    // (face-api.js, tfjs-image-recognition-base, etc.) to use the single
    // top-level copy. Without this, each nested copy registers the browser
    // platform independently, causing "Platform browser already set" and the
    // subsequent clone_ TypeError.
    const tfjsCore = path.resolve(
      __dirname,
      "node_modules/@tensorflow/tfjs-core"
    );
    const tfjsBackendWebgl = path.resolve(
      __dirname,
      "node_modules/@tensorflow/tfjs-backend-webgl"
    );
    const tfjsBackendCpu = path.resolve(
      __dirname,
      "node_modules/@tensorflow/tfjs-backend-cpu"
    );
    config.resolve.alias = {
      ...config.resolve.alias,
      "@tensorflow/tfjs-core": tfjsCore,
      "@tensorflow/tfjs-backend-webgl": tfjsBackendWebgl,
      "@tensorflow/tfjs-backend-cpu": tfjsBackendCpu,
    };
    return config;
  },
};

module.exports = nextConfig;
