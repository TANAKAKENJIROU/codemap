import React, { Suspense, useEffect, useState } from 'react';
import type { SyntaxHighlighterProps } from 'react-syntax-highlighter';

const PrismHighlighter = React.lazy(() =>
  import('react-syntax-highlighter').then((mod) => ({ default: mod.Prism })),
);

type PrismTheme = SyntaxHighlighterProps['style'];

export type LazySyntaxHighlighterProps = Omit<SyntaxHighlighterProps, 'style'> & {
  isLight?: boolean;
};

function PlainFallback({ children }: { children?: React.ReactNode }) {
  return (
    <pre
      style={{
        margin: 0,
        padding: '10px 12px',
        fontSize: '13px',
        lineHeight: 1.55,
        fontFamily: 'var(--font-code)',
        whiteSpace: 'pre',
        background: 'transparent',
        color: 'inherit',
      }}
    >
      {children}
    </pre>
  );
}

/**
 * Load Prism + theme only when Details actually renders source.
 */
export const LazySyntaxHighlighter: React.FC<LazySyntaxHighlighterProps> = ({
  isLight = false,
  children,
  ...rest
}) => {
  const [style, setStyle] = useState<PrismTheme | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    import('react-syntax-highlighter/dist/esm/styles/prism')
      .then((m) => {
        if (!cancelled) setStyle(isLight ? m.oneLight : m.oneDark);
      })
      .catch(() => {
        /* keep plain fallback */
      });
    return () => {
      cancelled = true;
    };
  }, [isLight]);

  if (!style) return <PlainFallback>{children}</PlainFallback>;

  return (
    <Suspense fallback={<PlainFallback>{children}</PlainFallback>}>
      <PrismHighlighter {...rest} style={style}>
        {children}
      </PrismHighlighter>
    </Suspense>
  );
};

export default LazySyntaxHighlighter;
