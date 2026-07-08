import { useState } from "react";

function initials(name: string): string {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
  return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
}

interface UserAvatarProps {
  /** User id used to load the avatar via GET /api/users/:id/avatar. */
  userId?: number | null;
  /** Display name — drives the initials fallback and alt text. */
  name: string;
  /** Whether the user has an uploaded avatar. When false, skip the request. */
  hasAvatar?: boolean;
  /** Optional local override (e.g. an object-URL preview during upload). */
  src?: string | null;
  size?: number;
  className?: string;
  "data-testid"?: string;
}

/**
 * Circular user avatar. Shows the uploaded photo when available and falls back
 * to the user's initials. The avatar endpoint is authenticated; the browser
 * sends the Clerk session cookie automatically with the <img> request.
 */
export default function UserAvatar({
  userId,
  name,
  hasAvatar,
  src,
  size = 40,
  className = "",
  "data-testid": testId,
}: UserAvatarProps) {
  const [errored, setErrored] = useState(false);
  const resolvedSrc = src
    ? src
    : hasAvatar && userId != null && !errored
      ? `/api/users/${userId}/avatar`
      : null;

  return (
    <span
      data-testid={testId}
      title={name}
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary/10 font-semibold text-primary ${className}`}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.4) }}
    >
      {resolvedSrc ? (
        <img
          src={resolvedSrc}
          alt={name}
          className="h-full w-full object-cover"
          onError={() => setErrored(true)}
        />
      ) : (
        initials(name)
      )}
    </span>
  );
}
