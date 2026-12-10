import type { ConfigContext, ExpoConfig } from 'expo/config';

export default ({ config }: ConfigContext): ExpoConfig => {
  const baseUrl = process.env.EXPO_PUBLIC_BASE_URL?.trim();
  return {
    ...config,
    name: config.name ?? 'LiteSpend: AI Voice Budget',
    slug: config.slug ?? 'litespend',
    experiments: baseUrl
      ? {
          ...config.experiments,
          baseUrl,
        }
      : undefined,
  };
};
