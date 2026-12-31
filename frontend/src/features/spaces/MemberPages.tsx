import { Link, useNavigate, useParams } from "react-router-dom";
import { useState } from "react";
import {
  acceptMember,
  changeRole,
  createInvitation,
  getInvitations,
  getMembers,
  removeMember,
  revokeInvitation,
  type Member,
  type Role,
  type Space,
} from "../../api/spaces";
import {
  ConfirmButton,
  ErrorText,
  Form,
  LoadError,
  Loading,
  useAction,
  useLoad,
  useTitle,
} from "../../components/ui";
import { useSpace } from "./SpacePages";
import { formatDate, getRoleName } from "./text";

const ROLE_HELP: Record<Space["type"], Record<Role, string>> = {
  group: {
    member: "Ser og registrerer fangster.",
    moderator: "Kan også fjerne andres fangster fra gruppa.",
    admin: "Kan også invitere og styre medlemmer.",
    owner: "Har alle rettigheter, også å velge administratorer.",
  },
  vald: {
    member: "Ser og registrerer fangster.",
    moderator: "Kan også godkjenne og rette fangster.",
    admin: "Kan også se og styre medlemmer.",
    owner: "Har alle rettigheter, også å velge administratorer.",
  },
};

function getName(member: Member) {
  return member.name || "Uten navn";
}

function Avatar({ member }: { member: Member }) {
  const words = getName(member).trim().split(/\s+/);
  const initials = [words[0], ...words.slice(1).slice(-1)]
    .map((word) => [...word][0])
    .join("")
    .toUpperCase();
  const isLeader = member.role === "owner" || member.role === "admin";
  return (
    <span aria-hidden="true" className={isLeader ? "avatar leader" : "avatar"}>
      {initials}
    </span>
  );
}

function WaitingMember({
  member,
  onChange,
}: {
  member: Member;
  onChange: () => void;
}) {
  const { space } = useSpace();
  const { isBusy, error, run } = useAction();
  const answer = (action: typeof acceptMember) =>
    void run(async () => {
      await action(space.slug, member.id);
      onChange();
    });
  return (
    <li className="stack padded">
      <div>
        <strong>{getName(member)}</strong>
        {member.email && <small>{member.email}</small>}
      </div>
      <ErrorText>{error}</ErrorText>
      <div className="buttons">
        <button
          aria-label={`Godta ${getName(member)}`}
          className="button"
          disabled={isBusy}
          onClick={() => answer(acceptMember)}
          type="button"
        >
          Godta
        </button>
        <button
          aria-label={`Avslå ${getName(member)}`}
          className="button secondary"
          disabled={isBusy}
          onClick={() => answer(removeMember)}
          type="button"
        >
          Avslå
        </button>
      </div>
    </li>
  );
}

export function MembersPage() {
  const { space } = useSpace();
  useTitle(`Medlemmer i ${space.name}`);
  const { data, error, reload } = useLoad(space.slug, (signal) =>
    getMembers(space.slug, signal),
  );
  if (error) {
    return (
      <main>
        <LoadError error={error} onRetry={reload} />
      </main>
    );
  }
  const waiting = data?.filter((member) => member.status === "waiting") ?? [];
  const active = data?.filter((member) => member.status === "active");
  return (
    <main className="stack">
      <h1>Medlemmer</h1>
      {waiting.length > 0 && (
        <section className="stack">
          <h2>Venter på å bli med</h2>
          <ul className="panel list">
            {waiting.map((member) => (
              <WaitingMember key={member.id} member={member} onChange={reload} />
            ))}
          </ul>
        </section>
      )}
      {!active ? (
        <Loading />
      ) : (
        <ul className="panel list">
          {active.map((member) => {
            const content = (
              <>
                <Avatar member={member} />
                <span className="grow">
                  <strong>
                    {getName(member)}
                    {member.isMe && " (deg)"}
                  </strong>
                  <small>
                    {member.email ?? `Med siden ${formatDate(member.joinedAt)}`}
                  </small>
                </span>
                <span className="tag">
                  {getRoleName(member.role, space.type)}
                </span>
              </>
            );
            return (
              <li key={member.id}>
                {!member.isMe ? (
                  <Link className="listRow" to={String(member.id)}>
                    {content}
                  </Link>
                ) : (
                  <div className="listRow">{content}</div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </main>
  );
}

function getRoles(space: Space): Role[] {
  const roles: Role[] = ["member"];
  if (space.allowed.includes("roles.giveModerator")) roles.push("moderator");
  if (space.allowed.includes("roles.giveAdmin")) roles.push("admin");
  if (space.allowed.includes("roles.giveOwner")) roles.push("owner");
  return roles;
}

export function MemberPage() {
  const { space } = useSpace();
  const { id } = useParams();
  const { data, error, reload } = useLoad(space.slug, (signal) =>
    getMembers(space.slug, signal),
  );
  const member = data?.find((item) => String(item.id) === id);
  useTitle(member ? getName(member) : "Medlem");
  const list = `/app/sted/${space.slug}/medlemmer`;

  if (error || (data && (!member || member.isMe))) {
    return (
      <main className="stack">
        <ErrorText>Fant ikke medlemmet.</ErrorText>
        <Link to={list}>Tilbake til medlemmer</Link>
      </main>
    );
  }
  if (!member) {
    return (
      <main>
        <Loading />
      </main>
    );
  }
  return (
    <main className="stack">
      <Link to={list}>Tilbake til medlemmer</Link>
      <h1>{getName(member)}</h1>
      {member.canManage && <ManageMember member={member} onChange={reload} />}
      <Link to="rapporter">Rapporter eller blokker</Link>
    </main>
  );
}

function ManageMember({
  member,
  onChange,
}: {
  member: Member;
  onChange: () => void;
}) {
  const { space } = useSpace();
  const navigate = useNavigate();
  const list = `/app/sted/${space.slug}/medlemmer`;
  return (
    <>
      <Form
        onSubmit={async ({ role }) => {
          await changeRole(space.slug, member.id, role as Role);
          onChange();
          void navigate(list);
        }}
        submitLabel="Lagre rolle"
      >
        <fieldset className="stack">
          <legend>Rolle i {space.name}</legend>
          {getRoles(space).map((role) => (
            <label className="panel choice" key={role}>
              <input
                defaultChecked={role === member.role}
                name="role"
                type="radio"
                value={role}
              />
              <span>
                <strong>{getRoleName(role, space.type)}</strong>
                <small>{ROLE_HELP[space.type][role]}</small>
              </span>
            </label>
          ))}
        </fieldset>
      </Form>
      {!space.allowed.includes("roles.giveAdmin") && (
        <small>
          Bare {space.type === "vald" ? "valdeieren" : "eieren"} kan gjøre noen
          til administrator.
        </small>
      )}
      <ConfirmButton
        confirmLabel="Ja, fjern"
        label={`Fjern ${getName(member)}`}
        onConfirm={async () => {
          await removeMember(space.slug, member.id);
          void navigate(list);
        }}
        question={`${getName(member)} mister tilgangen med en gang, og kan bare komme tilbake hvis en administrator godtar det.`}
      />
    </>
  );
}

function NewInvitation({ onCreated }: { onCreated: () => void }) {
  const { space } = useSpace();
  const [link, setLink] = useState<string | null>(null);
  const [isCopied, setIsCopied] = useState(false);

  if (link) {
    return (
      <section className="panel stack">
        <h2>Lenken er klar</h2>
        <p>Kopier den nå. Du kan ikke se den igjen senere.</p>
        <input
          aria-label="Lenke til invitasjonen"
          onFocus={(event) => event.target.select()}
          readOnly
          value={link}
        />
        <button
          className="button"
          onClick={() =>
            void navigator.clipboard.writeText(link).then(
              () => setIsCopied(true),
              () => setIsCopied(false),
            )
          }
          type="button"
        >
          {isCopied ? "Kopiert" : "Kopier lenken"}
        </button>
        <button
          className="button secondary"
          onClick={() => {
            setLink(null);
            setIsCopied(false);
          }}
          type="button"
        >
          Lag en til
        </button>
      </section>
    );
  }
  return (
    <Form
      onSubmit={async ({ maxUses, days }) => {
        const { token } = await createInvitation(
          space.slug,
          Number(maxUses),
          Number(days),
        );
        setLink(`${window.location.origin}/app/invitasjon#${token}`);
        onCreated();
      }}
      submitLabel="Lag lenke"
    >
      <label className="field">
        Hvor mange kan bruke den
        <select defaultValue="1" name="maxUses">
          <option value="1">1 person</option>
          <option value="3">3 personer</option>
          <option value="10">10 personer</option>
          <option value="50">50 personer</option>
        </select>
      </label>
      <label className="field">
        Hvor lenge den virker
        <select defaultValue="7" name="days">
          <option value="1">1 dag</option>
          <option value="7">7 dager</option>
          <option value="30">30 dager</option>
        </select>
      </label>
    </Form>
  );
}

export function InvitePage() {
  const { space } = useSpace();
  useTitle(`Inviter til ${space.name}`);
  const { data, error, reload } = useLoad(space.slug, (signal) =>
    getInvitations(space.slug, signal),
  );
  const revoke = useAction();
  if (!space.allowed.includes("invitations.manage")) {
    return (
      <main>
        <ErrorText>Bare administratorer kan invitere.</ErrorText>
      </main>
    );
  }
  return (
    <main className="stack">
      <h1>Inviter til {space.name}</h1>
      <p>
        Alle som får lenken, kan bli med til den er brukt opp eller går ut. Nye
        medlemmer får rollen medlem.
      </p>
      <NewInvitation onCreated={reload} />
      {Boolean(error) && <LoadError error={error} onRetry={reload} />}
      <ErrorText>{revoke.error}</ErrorText>
      {data && data.length > 0 && (
        <section className="stack">
          <h2>Aktive invitasjoner</h2>
          <ul className="panel list">
            {data.map((item) => (
              <li className="listRow" key={item.id}>
                <span>
                  <strong>
                    {item.useCount} av {item.maxUses} brukt
                  </strong>
                  <small>Til {formatDate(item.expiresAt)}</small>
                </span>
                <button
                  className="textButton"
                  disabled={revoke.isBusy}
                  onClick={() =>
                    void revoke.run(async () => {
                      await revokeInvitation(space.slug, item.id);
                      reload();
                    })
                  }
                  type="button"
                >
                  Trekk tilbake
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
