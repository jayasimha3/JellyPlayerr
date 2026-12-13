import type { Api } from "@jellyfin/sdk";
import type { BaseItemPerson } from "@jellyfin/sdk/lib/generated-client/models";
import { PersonKind } from "@jellyfin/sdk/lib/generated-client/models/person-kind";
import { getPersonImageUrl } from "../lib/images";
import FadeImage from "./ui/FadeImage";

interface CastRailProps {
  api: Api;
  people: BaseItemPerson[];
}

/** Horizontally-scrolling rail of cast (and, lacking cast, crew) photo chips for the detail page. */
export default function CastRail({ api, people }: CastRailProps) {
  const actors = people.filter((p) => p.Type === PersonKind.Actor || p.Type === PersonKind.GuestStar);
  // A documentary or special might have no credited actors — fall back to
  // directors/writers/creators rather than rendering an empty section.
  const shown = (actors.length > 0 ? actors : people).slice(0, 12);
  if (shown.length === 0) return null;

  return (
    <section className="flex flex-col gap-4">
      <h2 className="font-serif text-xl font-medium tracking-tight text-text">Cast</h2>
      <div className="-mx-4 -my-4 flex gap-5 overflow-x-auto px-4 py-4">
        {shown.map((person, i) => {
          const photoUrl = getPersonImageUrl(api, person, 260);
          return (
            <div key={person.Id ?? i} className="flex w-[8.25rem] flex-shrink-0 flex-col gap-2.5 text-center">
              <div className="h-[8.25rem] w-[8.25rem] overflow-hidden rounded-full bg-surface-raised ring-1 ring-border">
                {photoUrl ? (
                  <FadeImage src={photoUrl} alt="" loading="lazy" className="h-full w-full object-cover" />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-xs text-text-faint">
                    {person.Name}
                  </div>
                )}
              </div>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-text">{person.Name}</p>
                {person.Role ? (
                  <p className="truncate text-xs text-text-muted">{person.Role}</p>
                ) : (
                  person.Type && <p className="truncate text-xs text-text-muted">{person.Type}</p>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
