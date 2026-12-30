import { useEffect, useRef } from "react";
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
  const link = useRef<HTMLAnchorElement>(null);
  // Only where the map and the list are side by side.
  useEffect(() => {
    if (isSelected && matchMedia("(min-width: 70rem)").matches) {
      link.current?.scrollIntoView({ block: "nearest" });
    }
  }, [isSelected]);

  return (
    <Link
      className={`panel catchItem${isSelected ? " isSelected" : ""}`}
      ref={link}
      to={`/app/fangst/${item.id}`}
    >
      {item.photo && (
        <img
          alt=""
          decoding="async"
          loading="lazy"
          src={getSmallPhoto(item.photo)}
        />
      )}
      <span className="catchText">
        <span className="grow">
          <strong>{getTitle(item)}</strong>
          <span>{getSummary(item)}</span>
          {showSpace && <span>{item.space?.name ?? "Bare du ser den"}</span>}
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
