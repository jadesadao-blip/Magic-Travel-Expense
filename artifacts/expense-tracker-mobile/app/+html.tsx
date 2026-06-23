import { ScrollViewStyleReset } from "expo-router/html";
import type { PropsWithChildren } from "react";

export default function Root({ children }: PropsWithChildren) {
  return (
    <html lang="lo">
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta
          name="viewport"
          content="width=device-width, initial-scale=1, shrink-to-fit=no"
        />
        <ScrollViewStyleReset />
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){
  var p = window.location.pathname;
  if (p === '/mobile' || p.startsWith('/mobile/')) {
    var rest = p.slice('/mobile'.length) || '/';
    window.history.replaceState(
      null, '',
      rest + window.location.search + window.location.hash
    );
  }
})();`,
          }}
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
