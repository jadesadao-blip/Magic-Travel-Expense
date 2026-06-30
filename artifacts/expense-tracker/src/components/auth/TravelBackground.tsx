const icons = [
  {
    id: "airplane-1",
    path: "M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5l8 2.5z",
    top: "8%", left: "5%", size: 80, rotate: 30, opacity: 0.09, fill: "#eab308", anim: "float-a",
  },
  {
    id: "suitcase-1",
    path: "M20 7h-3V5c0-1.1-.9-2-2-2H9c-1.1 0-2 .9-2 2v2H4c-1.1 0-2 .9-2 2v11c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V9c0-1.1-.9-2-2-2zm-9-2h2v2h-2V5zm-4 0h2v2H7V5zM14 5h2v2h-2V5zM4 20V9h16v11H4z",
    top: "72%", left: "88%", size: 70, rotate: -15, opacity: 0.09, fill: "#6b7280", anim: "float-b",
  },
  {
    id: "globe-1",
    path: "M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-1 17.93c-3.95-.49-7-3.85-7-7.93 0-.62.08-1.21.21-1.79L9 15v1c0 1.1.9 2 2 2v1.93zm6.9-2.54c-.26-.81-1-1.39-1.9-1.39h-1v-3c0-.55-.45-1-1-1H8v-2h2c.55 0 1-.45 1-1V7h2c1.1 0 2-.9 2-2v-.41c2.93 1.19 5 4.06 5 7.41 0 2.08-.8 3.97-2.1 5.39z",
    top: "15%", left: "78%", size: 90, rotate: 10, opacity: 0.08, fill: "#eab308", anim: "float-a",
  },
  {
    id: "map-pin-1",
    path: "M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z",
    top: "55%", left: "3%", size: 55, rotate: -5, opacity: 0.09, fill: "#6b7280", anim: "float-b",
  },
  {
    id: "camera-1",
    path: "M9 3L7.17 5H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2h-3.17L15 3H9zm3 15c-2.76 0-5-2.24-5-5s2.24-5 5-5 5 2.24 5 5-2.24 5-5 5zm0-8c-1.65 0-3 1.35-3 3s1.35 3 3 3 3-1.35 3-3-1.35-3-3-3z",
    top: "85%", left: "20%", size: 60, rotate: 20, opacity: 0.09, fill: "#eab308", anim: "float-a",
  },
  {
    id: "banknote-1",
    path: "M11.8 10.9c-2.27-.59-3-1.2-3-2.15 0-1.09 1.01-1.85 2.7-1.85 1.78 0 2.44.85 2.5 2.1h2.21c-.07-1.72-1.12-3.3-3.21-3.81V3h-3v2.16c-1.94.42-3.5 1.68-3.5 3.61 0 2.31 1.91 3.46 4.7 4.13 2.5.6 3 1.48 3 2.41 0 .69-.49 1.79-2.7 1.79-2.06 0-2.87-.92-2.98-2.1h-2.2c.12 2.19 1.76 3.42 3.68 3.83V21h3v-2.15c1.95-.37 3.5-1.5 3.5-3.55 0-2.84-2.43-3.81-4.7-4.4z",
    top: "30%", left: "92%", size: 50, rotate: -20, opacity: 0.08, fill: "#6b7280", anim: "float-b",
  },
  {
    id: "passport-1",
    path: "M20 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zm-8 2.5c1.38 0 2.5 1.12 2.5 2.5S13.38 11.5 12 11.5 9.5 10.38 9.5 9 10.62 6.5 12 6.5zM17 17H7v-.9c0-1.67 3.33-2.5 5-2.5s5 .83 5 2.5V17z",
    top: "48%", left: "55%", size: 110, rotate: 8, opacity: 0.06, fill: "#eab308", anim: "float-a",
  },
  {
    id: "airplane-2",
    path: "M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5l8 2.5z",
    top: "65%", left: "68%", size: 45, rotate: -45, opacity: 0.09, fill: "#6b7280", anim: "float-b",
  },
  {
    id: "globe-2",
    path: "M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-1 17.93c-3.95-.49-7-3.85-7-7.93 0-.62.08-1.21.21-1.79L9 15v1c0 1.1.9 2 2 2v1.93zm6.9-2.54c-.26-.81-1-1.39-1.9-1.39h-1v-3c0-.55-.45-1-1-1H8v-2h2c.55 0 1-.45 1-1V7h2c1.1 0 2-.9 2-2v-.41c2.93 1.19 5 4.06 5 7.41 0 2.08-.8 3.97-2.1 5.39z",
    top: "88%", left: "50%", size: 40, rotate: 0, opacity: 0.08, fill: "#6b7280", anim: "float-a",
  },
  {
    id: "map-pin-2",
    path: "M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z",
    top: "5%", left: "42%", size: 48, rotate: 15, opacity: 0.09, fill: "#eab308", anim: "float-b",
  },
  {
    id: "suitcase-2",
    path: "M20 7h-3V5c0-1.1-.9-2-2-2H9c-1.1 0-2 .9-2 2v2H4c-1.1 0-2 .9-2 2v11c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V9c0-1.1-.9-2-2-2zm-9-2h2v2h-2V5zm-4 0h2v2H7V5zM14 5h2v2h-2V5zM4 20V9h16v11H4z",
    top: "22%", left: "18%", size: 42, rotate: -30, opacity: 0.08, fill: "#eab308", anim: "float-a",
  },
  {
    id: "camera-2",
    path: "M9 3L7.17 5H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2h-3.17L15 3H9zm3 15c-2.76 0-5-2.24-5-5s2.24-5 5-5 5 2.24 5 5-2.24 5-5 5zm0-8c-1.65 0-3 1.35-3 3s1.35 3 3 3 3-1.35 3-3-1.35-3-3-3z",
    top: "40%", left: "30%", size: 35, rotate: 25, opacity: 0.09, fill: "#6b7280", anim: "float-b",
  },
  {
    id: "airplane-3",
    path: "M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5l8 2.5z",
    top: "3%", left: "65%", size: 60, rotate: -20, opacity: 0.08, fill: "#eab308", anim: "float-b",
  },
  {
    id: "map-pin-3",
    path: "M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z",
    top: "92%", left: "72%", size: 46, rotate: 10, opacity: 0.09, fill: "#eab308", anim: "float-a",
  },
  {
    id: "suitcase-3",
    path: "M20 7h-3V5c0-1.1-.9-2-2-2H9c-1.1 0-2 .9-2 2v2H4c-1.1 0-2 .9-2 2v11c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V9c0-1.1-.9-2-2-2zm-9-2h2v2h-2V5zm-4 0h2v2H7V5zM14 5h2v2h-2V5zM4 20V9h16v11H4z",
    top: "60%", left: "42%", size: 38, rotate: 15, opacity: 0.08, fill: "#6b7280", anim: "float-b",
  },
  {
    id: "globe-3",
    path: "M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-1 17.93c-3.95-.49-7-3.85-7-7.93 0-.62.08-1.21.21-1.79L9 15v1c0 1.1.9 2 2 2v1.93zm6.9-2.54c-.26-.81-1-1.39-1.9-1.39h-1v-3c0-.55-.45-1-1-1H8v-2h2c.55 0 1-.45 1-1V7h2c1.1 0 2-.9 2-2v-.41c2.93 1.19 5 4.06 5 7.41 0 2.08-.8 3.97-2.1 5.39z",
    top: "35%", left: "8%", size: 55, rotate: -10, opacity: 0.09, fill: "#eab308", anim: "float-a",
  },
  {
    id: "banknote-2",
    path: "M11.8 10.9c-2.27-.59-3-1.2-3-2.15 0-1.09 1.01-1.85 2.7-1.85 1.78 0 2.44.85 2.5 2.1h2.21c-.07-1.72-1.12-3.3-3.21-3.81V3h-3v2.16c-1.94.42-3.5 1.68-3.5 3.61 0 2.31 1.91 3.46 4.7 4.13 2.5.6 3 1.48 3 2.41 0 .69-.49 1.79-2.7 1.79-2.06 0-2.87-.92-2.98-2.1h-2.2c.12 2.19 1.76 3.42 3.68 3.83V21h3v-2.15c1.95-.37 3.5-1.5 3.5-3.55 0-2.84-2.43-3.81-4.7-4.4z",
    top: "18%", left: "48%", size: 42, rotate: 25, opacity: 0.08, fill: "#6b7280", anim: "float-b",
  },
  {
    id: "camera-3",
    path: "M9 3L7.17 5H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2h-3.17L15 3H9zm3 15c-2.76 0-5-2.24-5-5s2.24-5 5-5 5 2.24 5 5-2.24 5-5 5zm0-8c-1.65 0-3 1.35-3 3s1.35 3 3 3 3-1.35 3-3-1.35-3-3-3z",
    top: "78%", left: "58%", size: 50, rotate: -15, opacity: 0.09, fill: "#eab308", anim: "float-a",
  },
  {
    id: "airplane-4",
    path: "M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5l8 2.5z",
    top: "50%", left: "75%", size: 36, rotate: 60, opacity: 0.08, fill: "#eab308", anim: "float-b",
  },
  {
    id: "map-pin-4",
    path: "M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z",
    top: "12%", left: "28%", size: 44, rotate: -8, opacity: 0.09, fill: "#6b7280", anim: "float-a",
  },
  {
    id: "passport-2",
    path: "M20 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zm-8 2.5c1.38 0 2.5 1.12 2.5 2.5S13.38 11.5 12 11.5 9.5 10.38 9.5 9 10.62 6.5 12 6.5zM17 17H7v-.9c0-1.67 3.33-2.5 5-2.5s5 .83 5 2.5V17z",
    top: "80%", left: "10%", size: 48, rotate: 20, opacity: 0.08, fill: "#6b7280", anim: "float-b",
  },
  {
    id: "globe-4",
    path: "M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-1 17.93c-3.95-.49-7-3.85-7-7.93 0-.62.08-1.21.21-1.79L9 15v1c0 1.1.9 2 2 2v1.93zm6.9-2.54c-.26-.81-1-1.39-1.9-1.39h-1v-3c0-.55-.45-1-1-1H8v-2h2c.55 0 1-.45 1-1V7h2c1.1 0 2-.9 2-2v-.41c2.93 1.19 5 4.06 5 7.41 0 2.08-.8 3.97-2.1 5.39z",
    top: "45%", left: "22%", size: 38, rotate: -5, opacity: 0.08, fill: "#6b7280", anim: "float-a",
  },
  {
    id: "banknote-3",
    path: "M11.8 10.9c-2.27-.59-3-1.2-3-2.15 0-1.09 1.01-1.85 2.7-1.85 1.78 0 2.44.85 2.5 2.1h2.21c-.07-1.72-1.12-3.3-3.21-3.81V3h-3v2.16c-1.94.42-3.5 1.68-3.5 3.61 0 2.31 1.91 3.46 4.7 4.13 2.5.6 3 1.48 3 2.41 0 .69-.49 1.79-2.7 1.79-2.06 0-2.87-.92-2.98-2.1h-2.2c.12 2.19 1.76 3.42 3.68 3.83V21h3v-2.15c1.95-.37 3.5-1.5 3.5-3.55 0-2.84-2.43-3.81-4.7-4.4z",
    top: "68%", left: "82%", size: 44, rotate: -25, opacity: 0.09, fill: "#eab308", anim: "float-b",
  },
  {
    id: "suitcase-4",
    path: "M20 7h-3V5c0-1.1-.9-2-2-2H9c-1.1 0-2 .9-2 2v2H4c-1.1 0-2 .9-2 2v11c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V9c0-1.1-.9-2-2-2zm-9-2h2v2h-2V5zm-4 0h2v2H7V5zM14 5h2v2h-2V5zM4 20V9h16v11H4z",
    top: "25%", left: "62%", size: 52, rotate: 10, opacity: 0.08, fill: "#eab308", anim: "float-a",
  },
  {
    id: "airplane-5",
    path: "M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5l8 2.5z",
    top: "95%", left: "35%", size: 42, rotate: 15, opacity: 0.08, fill: "#6b7280", anim: "float-b",
  },
  {
    id: "camera-4",
    path: "M9 3L7.17 5H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2h-3.17L15 3H9zm3 15c-2.76 0-5-2.24-5-5s2.24-5 5-5 5 2.24 5 5-2.24 5-5 5zm0-8c-1.65 0-3 1.35-3 3s1.35 3 3 3 3-1.35 3-3-1.35-3-3-3z",
    top: "2%", left: "15%", size: 38, rotate: -12, opacity: 0.09, fill: "#6b7280", anim: "float-a",
  },
];

const animStyles = `
@keyframes float-a {
  from { transform: var(--tw-rotate-base) translateY(0px); }
  to   { transform: var(--tw-rotate-base) translateY(-8px); }
}
@keyframes float-b {
  from { transform: var(--tw-rotate-base) translateY(0px); }
  to   { transform: var(--tw-rotate-base) translateY(8px); }
}
`;

export function TravelBackground() {
  return (
    <>
      <style>{animStyles}</style>
      <div
        className="pointer-events-none absolute inset-0 overflow-hidden z-0"
        aria-hidden="true"
      >
        {icons.map((icon) => {
          const rotateBase = `rotate(${icon.rotate}deg)`;
          const animName = icon.anim;
          const dur = icon.anim === "float-a" ? "11s" : "14s";
          return (
            <svg
              key={icon.id}
              xmlns="http://www.w3.org/2000/svg"
              viewBox="0 0 24 24"
              width={icon.size}
              height={icon.size}
              fill={icon.fill}
              style={{
                position: "absolute",
                top: icon.top,
                left: icon.left,
                opacity: icon.opacity,
                ["--tw-rotate-base" as string]: rotateBase,
                transform: rotateBase,
                animation: `${animName} ${dur} ease-in-out infinite alternate`,
              }}
            >
              <path d={icon.path} />
            </svg>
          );
        })}
      </div>
    </>
  );
}
