import { ScrollViewStyleReset } from 'expo-router/html';
import type { PropsWithChildren } from 'react';

export default function Root({ children }: PropsWithChildren) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta
          name="viewport"
          content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, shrink-to-fit=no, viewport-fit=cover"
        />
        <link rel="manifest" href="/litespend/manifest.json" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="default" />
        <meta name="apple-mobile-web-app-title" content="LiteSpend" />
        <meta name="theme-color" content="#FAF6F2" />
        <link rel="apple-touch-icon" sizes="180x180" href="/litespend/apple-touch-icon.png?v=3" />
        <style>
          {
            'html, body { background-color: #FAF6F2; touch-action: manipulation; overscroll-behavior-y: none; } input, textarea, select { font-size: 16px !important; }'
          }
        </style>
        <ScrollViewStyleReset />
      </head>
      <body>{children}</body>
    </html>
  );
}
