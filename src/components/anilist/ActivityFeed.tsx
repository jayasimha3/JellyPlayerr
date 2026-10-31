import { useEffect, useState } from "react";
import { useAniList } from "../../lib/AniListContext";
import { timeAgo, type ActivityScope, type AniListActivity } from "../../lib/anilist";
import FadeImage from "../ui/FadeImage";
import { Poster, openExternal } from "./shared";

function Avatar({ src, name }: { src: string | null; name: string }) {
  return (
    <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center overflow-hidden rounded-full bg-surface-raised text-xs font-semibold text-text-muted">
      {src ? <FadeImage src={src} alt="" draggable={false} className="h-full w-full object-cover" /> : name[0]?.toUpperCase()}
    </div>
  );
}

function ActivityRow({ item }: { item: AniListActivity }) {
  return (
    <button
      type="button"
      onClick={() => openExternal(item.siteUrl)}
      className="flex w-full cursor-pointer items-start gap-3 border-b border-border px-3.5 py-3 text-left transition-colors last:border-b-0 hover:bg-surface-raised/60"
    >
      <Avatar src={item.userAvatar} name={item.userName} />
      <div className="min-w-0 flex-1 text-[13px] leading-snug text-text-muted">
        <span className="font-semibold text-text">{item.userName}</span> {item.status}{" "}
        {item.progress ? `${item.progress} of ` : ""}
        <span className="font-semibold text-text">{item.mediaTitle}</span>
        <p className="mt-0.5 text-[11.5px] text-text-faint">{timeAgo(item.createdAt)}</p>
      </div>
      <Poster src={item.mediaCover} color={null} className="h-11 w-[30px]" />
    </button>
  );
}

const SCOPES: Array<[ActivityScope, string]> = [
  [ "following", "Following"],
  ["me", "Me"],
];

/**
 * Recent anime list activity: from the people you follow (AniList's own
 * "Following" feed) or just your own. Re-fetches each time it's shown, with
 * the previous result on screen meanwhile.
 */
export default function ActivityFeed() {
  const { activity, loadActivity } = useAniList();
  const [initialScope] = useState(activity.scope);

  useEffect(() => {
    void loadActivity(initialScope);
  }, [loadActivity, initialScope]);

  return (
    <div className="flex flex-col">
      <div className="flex items-center gap-1 border-b border-border px-3 py-2">
        {SCOPES.map(([scope, label]) => (
          <button
            key={scope}
            type="button"
            aria-pressed={activity.scope === scope}
            onClick={() => void loadActivity(scope)}
            className={`cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
              activity.scope === scope ? "bg-surface-raised text-text" : "text-text-muted hover:text-text"
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      {activity.error && <p className="px-4 py-3 text-sm text-danger">{activity.error}</p>}
      {activity.items === null ? (
        !activity.error && <p className="px-4 py-8 text-center text-sm text-text-muted">Loading activity…</p>
      ) : activity.items.length === 0 ? (
        <p className="px-4 py-8 text-center text-sm text-text-muted">
          {activity.scope === "following"
            ? "No recent activity from people you follow."
            : "You haven't logged any anime activity yet."}
        </p>
      ) : (
        activity.items.map((item) => <ActivityRow key={item.id} item={item} />)
      )}
    </div>
  );
}
