import { Link } from "react-router-dom";
import type { SharedCatch } from "../../api/sharedCatches";
import { Icon } from "../../components/Icon";
import {
  formatLength,
  getSmallPhoto,
  getSummary,
  getTitle,
  STATUS_NAMES,
} from "./text";

// One catch in a list. A photo gets the full width.
export function CatchItem({
  item,
  isSelected = false,
  showSpace = false,
}: {
  item: SharedCatch;
  isSelected?: boolean; // On the map
  showSpace?: boolean;
}) {
  const isApproved = item.status === "approved";

  return (
    <Link
      className={`panel catchItem${isSelected ? " isSelected" : ""}`}
      to={`/app/fangst/${item.id}`}
    >
      {item.photo ? (
        <img
          alt=""
          decoding="async"
          loading="lazy"
          src={getSmallPhoto(item.photo)}
        />
      ) : (
        <span className="noPhoto">
          <Icon name="fish" />
        </span>
      )}
      <span className="catchText">
        <span className="grow">
          <strong>{getTitle(item)}</strong>
          <span>{getSummary(item)}</span>
          {showSpace && <span>{item.space?.name ?? "Bare du ser den"}</span>}
          {item.status === "returned" && item.reviewNote && (
            <span className="status">{item.reviewNote}</span>
          )}
        </span>
        <span className="catchAside">
          {item.weight !== null && item.length !== null && (
            <b>{formatLength(item.length)}</b>
          )}
          {item.location === "hidden" && item.space && (
            <span className="withIcon">
              <Icon name="lock" />
              Skjult sted
            </span>
          )}
          {item.status && !isApproved && (
            <b className="status">{STATUS_NAMES[item.status]}</b>
          )}
        </span>
      </span>
    </Link>
  );
}
