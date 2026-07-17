import type { Trip, TripParticipant } from "@workspace/api-client-react";
import UserAvatar from "@/components/UserAvatar";
import { useI18n } from "@/i18n";

const MAX_STACK = 4;

/**
 * Creator (owner) name + avatar on the left, participant avatar stack (photos
 * or initials only — no names) with a head-count on the right. Used by the
 * trip cards on the Dashboard and the Trips list.
 */
export default function TripPeopleRow({ trip }: { trip: Trip }) {
  const { t } = useI18n();
  const participants: TripParticipant[] = trip.participants ?? [];
  const shown = participants.slice(0, MAX_STACK);
  const extra = participants.length - shown.length;

  return (
    <div className="flex items-center justify-between gap-2" data-testid={`trip-people-${trip.id}`}>
      <div className="flex items-center gap-1.5 min-w-0">
        <UserAvatar
          userId={trip.ownerId}
          name={trip.ownerName}
          hasAvatar={trip.ownerHasAvatar}
          size={20}
          data-testid={`trip-owner-avatar-${trip.id}`}
        />
        <span className="text-xs text-muted-foreground truncate" data-testid={`trip-owner-name-${trip.id}`}>
          {trip.ownerName}
        </span>
      </div>
      {participants.length > 0 && (
        <div className="flex items-center gap-1.5 shrink-0">
          <div className="flex -space-x-1.5">
            {shown.map((p, i) => (
              <UserAvatar
                key={p.userId ?? `${p.userName}-${i}`}
                userId={p.userId}
                name={p.userName}
                hasAvatar={p.hasAvatar}
                size={20}
                className="ring-2 ring-card"
              />
            ))}
            {extra > 0 && (
              <span
                className="inline-flex shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground font-semibold ring-2 ring-card"
                style={{ width: 20, height: 20, fontSize: 9 }}
              >
                +{extra}
              </span>
            )}
          </div>
          <span className="text-[10px] font-semibold text-muted-foreground tabular-nums">
            {t.tripsList.people(participants.length)}
          </span>
        </div>
      )}
    </div>
  );
}
