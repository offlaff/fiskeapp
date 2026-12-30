import type { Catch } from "../api/catches";

type CatchCardProps = {
  item: Omit<Catch, "published">;
};

function capitalizeFirstLetter(value: string) {
  return value.length === 0
    ? ""
    : value.charAt(0).toUpperCase() + value.slice(1);
}

function getSafeImageUrl(value: string | null) {
  if (!value) {
    return "";
  }

  try {
    const imageUrl = new URL(value, window.location.origin);
    return ["http:", "https:"].includes(imageUrl.protocol)
      ? imageUrl.href
      : "";
  } catch {
    return "";
  }
}

export function CatchCard({ item }: CatchCardProps) {
  const formattedDate = new Date(item.date).toLocaleDateString("no-NB");
  const imageUrl = getSafeImageUrl(item.image);

  return (
    <article className="fishCard">
      <div>
        <h2 className="h4">
          {item.weight}kg - {item.speciesName ?? "Ukjent fiskeslag"}
        </h2>
        <h3 className="h6">
          {item.name} - {formattedDate}
        </h3>
        <span className="h6">
          {item.length}cm - {capitalizeFirstLetter(item.bait)}
          {item.baitInfo && (
            <span className="text-muted">
              {` ${capitalizeFirstLetter(item.baitInfo)}`}
            </span>
          )}
        </span>
      </div>

      <div className={!imageUrl ? "missingImage" : undefined}>
        {imageUrl ? (
          <>
            <div
              aria-hidden="true"
              style={{ backgroundImage: `url("${imageUrl}")` }}
            />
            <img
              alt={`Fangst registrert av ${item.name}`}
              src={imageUrl}
            />
          </>
        ) : (
          "Ingen bilde"
        )}
      </div>
    </article>
  );
}
