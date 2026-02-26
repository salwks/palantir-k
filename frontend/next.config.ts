import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: [
    '@deck.gl/core',
    '@deck.gl/layers',
    '@deck.gl/geo-layers',
    '@deck.gl/aggregation-layers',
    '@deck.gl/react',
    '@luma.gl/core',
    '@luma.gl/webgl',
    '@luma.gl/shadertools',
    '@luma.gl/engine',
    '@math.gl/core',
    '@math.gl/geospatial',
    '@math.gl/polygon',
    '@loaders.gl/core',
    '@loaders.gl/images',
    'maplibre-gl',
    'react-map-gl',
  ],
  turbopack: {},
};

export default nextConfig;
