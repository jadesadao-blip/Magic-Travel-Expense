import type { PropsWithChildren } from "react";

import { FONT_FACE_CSS } from "@/constants/webFonts";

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
        <style
          id="app-web-font-faces"
          dangerouslySetInnerHTML={{
            __html: FONT_FACE_CSS,
          }}
        />
        <style
          dangerouslySetInnerHTML={{
            __html: `html,body{height:100%}body>div{display:flex;flex-direction:column;height:100%}`,
          }}
        />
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
