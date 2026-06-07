{pkgs}: {
    deps = [
      pkgs.systemd
      pkgs.xorg.libXScrnSaver
      pkgs.xorg.libXtst
      pkgs.xorg.libXrender
      pkgs.xorg.libXi
      pkgs.xorg.libXcursor
      pkgs.chromium
      pkgs.libgbm
      pkgs.xorg.libxshmfence
      pkgs.xorg.libXrandr
      pkgs.xorg.libXfixes
      pkgs.xorg.libXext
      pkgs.xorg.libXdamage
      pkgs.xorg.libXcomposite
      pkgs.xorg.libxcb
      pkgs.xorg.libX11
      pkgs.gdk-pixbuf
      pkgs.gtk3
      pkgs.alsa-lib
      pkgs.cairo
      pkgs.pango
      pkgs.expat
      pkgs.mesa
      pkgs.libxkbcommon
      pkgs.libdrm
      pkgs.dbus
      pkgs.cups
      pkgs.at-spi2-core
      pkgs.at-spi2-atk
      pkgs.atk
      pkgs.nspr
      pkgs.nss
      pkgs.glib
    ];
  }
  