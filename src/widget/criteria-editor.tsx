import { useEffect, useRef, useState } from "react";
import { cityOf } from "../homes/cities.ts";
import {
  type Change,
  type CriterionId,
  changeBetween,
  commuteId,
  commuteKey,
  type Nearby,
  type Priority,
  placeNames,
  type Range,
  type RefinedSearch,
  statusLabels,
  typeLabel,
  uncheckedLabel,
} from "../homes/criteria.ts";
import {
  type Bound,
  COMMUTE_MINUTES,
  COMMUTE_TEXT,
  COMMUTES_MOST,
  criteriaInput,
  insideList,
  insideRange,
  PLACE_MILES,
  PRICE_MOST,
  ROOMS_MOST,
  SQUARE_FEET_MOST,
  toCriteria,
  ZIPS_MOST,
} from "../homes/criteria-input.ts";
import { type PlaceKind, type PropertyType, placeKinds, propertyTypes, type Status } from "../homes/home.ts";

/**
 * Where the editor opens: at one row, from that row's chip; at a new, empty Commute Location; or at the top, from
 * "All filters".
 */
export type EditorRow = CriterionId | "unchecked" | "newCommute" | null;

type RangeField = "price" | "beds" | "baths" | "squareFeet";
type RangeForm = { min: string; max: string; priority: Priority };
type ListForm = { text: string; priority: Priority };
type PlaceForm = { miles: string; priority: Priority };
type NewRow = `new:${number}`;
// Its row keeps one id while its name is typed over. `matched` is the full address the last search found for `address`.
type CommuteForm = {
  row: CriterionId | NewRow;
  name: string;
  address: string;
  minutes: string;
  priority: Priority;
  matched?: { address: string; full: string };
};
type TypesForm = { types: PropertyType[]; priority: Priority };
type Form = Record<RangeField, RangeForm> & {
  /** As typed: the shared schema checks it is a US city and its state when the editor is applied. */
  city: string;
  status: Status;
  zips: ListForm;
  propertyTypes: TypesForm;
  nearby: Record<PlaceKind, PlaceForm>;
  commutes: CommuteForm[];
  uncheckedRequests: string[];
};

const text = (value: number | undefined) => (value === undefined ? "" : String(value));
const rangeForm = (range: Range | undefined): RangeForm => ({
  min: text(range?.min),
  max: text(range?.max),
  priority: range?.priority ?? "must",
});

const placeForm = (place: Nearby | undefined): PlaceForm => ({
  miles: text(place?.maxMiles),
  priority: place?.priority ?? "must",
});

const newCommute = (index: number): CommuteForm => ({
  row: `new:${index}`,
  name: "",
  address: "",
  minutes: String(COMMUTE_MINUTES.usual),
  priority: "must",
});

function formOf({ criteria, uncheckedRequests }: RefinedSearch, addresses: Record<string, string>): Form {
  const { city, status, price, beds, baths, squareFeet, zips, propertyTypes: types, nearby, commutes } = criteria;
  return {
    city,
    status,
    price: rangeForm(price),
    beds: rangeForm(beds),
    baths: rangeForm(baths),
    squareFeet: rangeForm(squareFeet),
    zips: { text: zips?.codes.join(", ") ?? "", priority: zips?.priority ?? "must" },
    propertyTypes: { types: types?.types ?? [], priority: types?.priority ?? "must" },
    nearby: Object.fromEntries(
      placeKinds.map((kind) => [kind, placeForm(nearby?.find((place) => place.kind === kind))]),
    ) as Form["nearby"],
    commutes: (commutes ?? []).map(({ name, address, maxMinutes, priority }) => {
      const full = addresses[commuteKey(name)];
      return {
        row: commuteId(name),
        name,
        address,
        minutes: text(maxMinutes),
        priority,
        ...(full ? { matched: { address, full } } : {}),
      };
    }),
    uncheckedRequests,
  };
}

// An empty box is no bound; anything else goes to the schema as a number, which rejects what isn't one.
const bound = (value: string) => (value.trim() === "" ? undefined : Number(value));

// A Wish stays only while its need is a must-have and the Wish still lies within it (spec #49); a new Wish comes only
// by chat.
function rangeArgument(form: RangeForm, wish: Bound | undefined) {
  const [min, max] = [bound(form.min), bound(form.max)];
  if (min === undefined && max === undefined) return undefined;
  const need = { ...(min === undefined ? {} : { min }), ...(max === undefined ? {} : { max }) };
  const kept = form.priority === "must" && wish && insideRange(need, wish);
  return { ...need, priority: form.priority, ...(kept ? { ideally: wish } : {}) };
}

function listArgument<K extends string, V extends string>(
  key: K,
  items: V[],
  priority: Priority,
  wish: V[] | undefined,
) {
  if (items.length === 0) return undefined;
  const kept = priority === "must" && wish && insideList(items, wish);
  return { [key]: items, priority, ...(kept ? { ideally: { [key]: wish } } : {}) } as Record<K, V[]> & {
    priority: Priority;
    ideally?: Record<K, V[]>;
  };
}

const placesIn = ({ nearby }: Form) =>
  placeKinds.flatMap((kind) => {
    const maxMiles = bound(nearby[kind].miles);
    return maxMiles === undefined ? [] : [{ kind, maxMiles, priority: nearby[kind].priority }];
  });

// A row with no name and no address is no Criterion, as an empty range is.
const commutesIn = ({ commutes }: Form) => commutes.filter(({ name, address }) => name.trim() || address.trim());

/** The editor's form as search_homes's criteria argument, which the shared schema then checks. */
function inputOf(form: Form, { criteria }: RefinedSearch) {
  const codes = form.zips.text.split(/[\s,]+/).filter((code) => code !== "");
  return {
    city: form.city,
    status: form.status,
    // A price's Wish belongs to its Status: a sale's Wish means nothing for a rent.
    price: rangeArgument(form.price, form.status === criteria.status ? criteria.price?.ideally : undefined),
    beds: rangeArgument(form.beds, criteria.beds?.ideally),
    baths: rangeArgument(form.baths, criteria.baths?.ideally),
    squareFeet: rangeArgument(form.squareFeet, criteria.squareFeet?.ideally),
    zips: listArgument("codes", codes, form.zips.priority, criteria.zips?.ideally?.codes),
    // In the search's own order, which its chip shows, with newly ticked types after it.
    propertyTypes: listArgument(
      "types",
      form.propertyTypes.types,
      form.propertyTypes.priority,
      criteria.propertyTypes?.ideally?.types,
    ),
    // An empty distance is no Criterion, as an empty range is.
    nearby: placesIn(form),
    commutes: commutesIn(form).map(({ name, address, minutes, priority }) => ({
      name,
      address,
      // An emptied box counts as 0, which the schema refuses, so its 30 for chat never replaces a limit set by hand.
      maxMinutes: Number(minutes),
      priority,
    })),
  };
}

const many = new Intl.NumberFormat("en-US");

// What the person reads under a row the shared schema rejects: a value out of its range, or a min above its max. The
// schema's own messages are written for ChatGPT, so the person gets these instead.
const rangeNouns: Record<RangeField, string> = {
  price: "price",
  beds: "beds",
  baths: "baths",
  squareFeet: "square feet",
};
const valueRules: Record<RangeField, string> = {
  price: `The price must be whole dollars, from $1 to $${many.format(PRICE_MOST)}.`,
  beds: `Beds must be a whole number, from 0 to ${ROOMS_MOST}.`,
  baths: `Baths must be a whole or half number, such as 2 or 2.5, from 0 to ${ROOMS_MOST}.`,
  squareFeet: `Square feet must be a whole number, from 1 to ${many.format(SQUARE_FEET_MOST)}.`,
};

// An issue on a bound or a ZIP carries its path below the field; one on the whole range is its min and max disagreeing,
// since the editor never sends a Wish the schema could refuse.
function problemOf(
  { code, path }: { code: string; path: PropertyKey[] },
  form: Form,
): [CriterionId | NewRow, string] | null {
  const field = path[0];
  if (field === "commutes") {
    const commutes = commutesIn(form);
    // An issue on the whole list is two rows with one name, since the editor never adds a sixth: the later one is told.
    const keys = commutes.map(({ name }) => commuteKey(name));
    const at = path.length > 1 ? Number(path[1]) : keys.findIndex((key, index) => keys.indexOf(key) < index);
    const commute = commutes[at];
    if (!commute) return null;
    if (path.length === 1) return [commute.row, "Another commute location has this name."];
    const { least, most } = COMMUTE_MINUTES;
    return [
      commute.row,
      path[2] === "maxMinutes"
        ? `The drive must be whole minutes, from ${least} to ${most}.`
        : "Enter a name and an address.",
    ];
  }
  if (field === "city") return ["city", "Enter a US city and its two-letter state, as City, ST."];
  if (field === "zips") {
    const tooMany = code === "too_big" && path.length === 2;
    return [
      "zips",
      tooMany ? `Enter at most ${ZIPS_MOST} ZIP codes.` : "Each ZIP code must be 5 digits, such as 78704.",
    ];
  }
  if (field === "nearby") {
    const place = placesIn(form)[Number(path[1])];
    if (!place) return null;
    const { least, most } = PLACE_MILES;
    return [
      `nearby:${place.kind}`,
      `The distance to a ${placeNames[place.kind]} must be from ${least} to ${most} miles.`,
    ];
  }
  if (field !== "price" && field !== "beds" && field !== "baths" && field !== "squareFeet") return null;
  const noun = rangeNouns[field];
  return [field, path.length > 1 ? valueRules[field] : `The min ${noun} can't be more than the max ${noun}.`];
}

const rows: { field: RangeField; legend: string; step: number }[] = [
  { field: "price", legend: "Price", step: 1 },
  { field: "beds", legend: "Beds", step: 1 },
  { field: "baths", legend: "Baths", step: 0.5 },
  { field: "squareFeet", legend: "Square feet", step: 1 },
];

/**
 * The Criteria Editor, labelled "All filters" over the Results Panel: one row per Criterion, each with its Must-have or Nice-to-have
 * setting, and the Unchecked Requests, which it can remove but not add. Applying hands over the edited search and
 * its Change, after the shared schema accepts it, so the panel never sends Criteria the tools reject.
 */
export function CriteriaEditor({
  search,
  addresses,
  at,
  onApply,
  onClose,
}: {
  search: RefinedSearch;
  /** The full address each Commute Location matched, by the name commuteKey gives it. */
  addresses: Record<string, string>;
  at: EditorRow;
  onApply: (search: RefinedSearch, change: Change) => void;
  onClose: () => void;
}) {
  const [form, setForm] = useState(() => {
    const opened = formOf(search, addresses);
    return at === "newCommute" ? { ...opened, commutes: [...opened.commutes, newCommute(0)] } : opened;
  });
  const [problems, setProblems] = useState<Partial<Record<CriterionId | NewRow, string>>>({});
  const dialog = useRef<HTMLDialogElement>(null);

  // A native modal dialog, so the platform holds keyboard focus inside it and makes the panel behind it inert. It opens
  // with focus in the row its chip shows, or on the first field from "All filters". Adding or removing a Commute
  // Location moves focus the same way, so it is never lost with a button that goes.
  const [focus, setFocus] = useState<{ row: string }>({ row: at === "newCommute" ? "new:0" : (at ?? "city") });
  const added = useRef(at === "newCommute" ? 1 : 0);
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
    // Compared, not put in a selector: a Commute Location's name can hold a quote.
    const places = [...(dialog.current?.querySelectorAll<HTMLElement>("[data-row]") ?? [])];
    const place = places.find(({ dataset }) => dataset.row === focus.row);
    place?.querySelector<HTMLElement>("input, select, button")?.focus();
  }, [focus]);

  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm((last) => ({ ...last, [key]: value }));
  const setRange = (field: RangeField, part: Partial<RangeForm>) => set(field, { ...form[field], ...part });

  const applyForm = () => {
    const parsed = criteriaInput.safeParse(inputOf(form, search));
    if (!parsed.success) {
      // One message a row, the first the schema found: it checks a min against its max only once both values pass.
      const found = parsed.error.issues.map((issue) => problemOf(issue, form)).filter((problem) => problem !== null);
      setProblems(Object.fromEntries([...found].reverse()));
      return;
    }
    const { city } = parsed.data;
    if (!city) {
      setProblems({ city: "Enter a US city and its two-letter state, as City, ST." });
      return;
    }
    const criteria = toCriteria(city, parsed.data);
    const removed = search.uncheckedRequests.filter((request) => !form.uncheckedRequests.includes(request));
    const change = changeBetween(search.criteria, criteria);
    const changed = { ...change, removed: [...change.removed, ...removed.map(uncheckedLabel)] };
    const same = changed.added.length + changed.removed.length + changed.changed.length === 0;
    if (same) return onClose();
    onApply({ criteria, uncheckedRequests: form.uncheckedRequests }, changed);
  };

  const priority = (value: Priority, onChange: (value: Priority) => void, name = "Priority") => (
    <label>
      Priority
      <select aria-label={name} value={value} onChange={(event) => onChange(event.target.value as Priority)}>
        <option value="must">Required</option>
        <option value="nice">Preferred</option>
      </select>
    </label>
  );
  const problem = (field: CriterionId | NewRow) =>
    problems[field] && (
      <p className="problem" role="alert">
        {problems[field]}
      </p>
    );

  return (
    <dialog
      ref={dialog}
      className="editor"
      aria-label="All filters"
      // Escape closes it through the person's Cancel, so the panel's state and focus follow.
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <h2>All filters</h2>
      <form
        // The shared schema decides what applies, so the row's own message shows, not the browser's.
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          applyForm();
        }}
      >
        <fieldset data-row="city" aria-invalid={problems.city !== undefined}>
          <legend>City</legend>
          <input
            aria-label="City"
            value={form.city}
            // A ZIP and a Commute Location belong to one city, so a new City starts with none (the owner's decisions in
            // #54 and #82). Typing the search's own city back, in any casing, brings its own back.
            onChange={(event) => {
              const city = event.target.value;
              const own = cityOf(city)?.toLowerCase() === search.criteria.city.toLowerCase();
              const opened = formOf(search, addresses);
              setForm((last) => ({
                ...last,
                city,
                ...(own
                  ? { zips: opened.zips, commutes: opened.commutes }
                  : { zips: { text: "", priority: last.zips.priority }, commutes: [] }),
              }));
            }}
          />
          {problem("city")}
        </fieldset>
        <fieldset data-row="status">
          <legend>Status</legend>
          <select
            aria-label="Status"
            value={form.status}
            // A sale total and a monthly rent are different units, so a new Status starts with no price.
            onChange={(event) =>
              setForm((last) => ({
                ...last,
                status: event.target.value as Status,
                price: { min: "", max: "", priority: last.price.priority },
              }))
            }
          >
            <option value="forSale">{statusLabels.forSale}</option>
            <option value="forRent">{statusLabels.forRent}</option>
          </select>
        </fieldset>
        {rows.map(({ field, legend, step }) => (
          <fieldset key={field} data-row={field} aria-invalid={problems[field] !== undefined}>
            <legend>{legend}</legend>
            <label>
              Min
              <input
                type="number"
                inputMode="decimal"
                step={step}
                value={form[field].min}
                onChange={(event) => setRange(field, { min: event.target.value })}
              />
            </label>
            <label>
              Max
              <input
                type="number"
                inputMode="decimal"
                step={step}
                value={form[field].max}
                onChange={(event) => setRange(field, { max: event.target.value })}
              />
            </label>
            {priority(form[field].priority, (value) => setRange(field, { priority: value }))}
            {problem(field)}
          </fieldset>
        ))}
        <fieldset data-row="propertyTypes">
          <legend>Property types</legend>
          <div className="types">
            {propertyTypes.map((type) => (
              <label key={type} className="check">
                <input
                  type="checkbox"
                  checked={form.propertyTypes.types.includes(type)}
                  onChange={(event) => {
                    const types = form.propertyTypes.types.filter((each) => each !== type);
                    set("propertyTypes", {
                      ...form.propertyTypes,
                      types: event.target.checked ? [...types, type] : types,
                    });
                  }}
                />
                {typeLabel(type)}
              </label>
            ))}
          </div>
          {priority(form.propertyTypes.priority, (value) =>
            set("propertyTypes", { ...form.propertyTypes, priority: value }),
          )}
        </fieldset>
        <fieldset data-row="zips" aria-invalid={problems.zips !== undefined}>
          <legend>ZIPs</legend>
          <label>
            ZIP codes
            <input
              type="text"
              inputMode="numeric"
              placeholder="78704, 78703"
              value={form.zips.text}
              onChange={(event) => set("zips", { ...form.zips, text: event.target.value })}
            />
          </label>
          {priority(form.zips.priority, (value) => set("zips", { ...form.zips, priority: value }))}
          {problem("zips")}
        </fieldset>
        <fieldset data-row="nearby">
          <legend>Nearby</legend>
          {placeKinds.map((kind) => {
            const place = form.nearby[kind];
            const setPlace = (part: Partial<PlaceForm>) =>
              set("nearby", { ...form.nearby, [kind]: { ...place, ...part } });
            const wrong = problems[`nearby:${kind}`] !== undefined;
            return (
              <div key={kind} className="place" data-row={`nearby:${kind}`}>
                <label>
                  Closest {placeNames[kind]} within
                  <span>
                    <input
                      type="number"
                      inputMode="decimal"
                      step={0.1}
                      aria-label={`Closest ${placeNames[kind]} within, in miles`}
                      aria-invalid={wrong}
                      value={place.miles}
                      onChange={(event) => setPlace({ miles: event.target.value })}
                    />{" "}
                    mi
                  </span>
                </label>
                {priority(place.priority, (value) => setPlace({ priority: value }), `Priority for ${placeNames[kind]}`)}
                {problem(`nearby:${kind}`)}
              </div>
            );
          })}
        </fieldset>
        <fieldset data-row="commutes">
          <legend>Commute locations</legend>
          {form.commutes.map((commute) => {
            const { row, name, address, matched } = commute;
            const setCommute = (part: Partial<CommuteForm>) =>
              set(
                "commutes",
                form.commutes.map((each) => (each.row === row ? { ...each, ...part } : each)),
              );
            const called = name.trim() || "New commute location";
            return (
              <fieldset key={row} className="commute" data-row={row} aria-label={called} aria-invalid={!!problems[row]}>
                <label>
                  Name
                  <input
                    type="text"
                    placeholder="Office"
                    maxLength={COMMUTE_TEXT.name}
                    value={name}
                    onChange={(event) => setCommute({ name: event.target.value })}
                  />
                </label>
                <label className="address">
                  Address
                  <input
                    type="text"
                    placeholder="Street address or landmark"
                    maxLength={COMMUTE_TEXT.address}
                    value={address}
                    onChange={(event) => setCommute({ address: event.target.value })}
                  />
                </label>
                <label>
                  Within
                  <span>
                    <input
                      type="number"
                      inputMode="numeric"
                      aria-label="Within, in minutes"
                      value={commute.minutes}
                      onChange={(event) => setCommute({ minutes: event.target.value })}
                    />{" "}
                    min
                  </span>
                </label>
                {priority(commute.priority, (value) => setCommute({ priority: value }), `Priority for ${called}`)}
                <button
                  type="button"
                  className="remove"
                  aria-label={`Remove ${called}`}
                  onClick={() => {
                    set(
                      "commutes",
                      form.commutes.filter((each) => each.row !== row),
                    );
                    setFocus({ row: "addCommute" });
                  }}
                >
                  ×
                </button>
                {matched?.address === address && <p className="hint">Matched: {matched.full}</p>}
                {problem(row)}
              </fieldset>
            );
          })}
          {form.commutes.length < COMMUTES_MOST && (
            <div data-row="addCommute">
              <button
                type="button"
                className="add"
                onClick={() => {
                  const next = newCommute(added.current++);
                  set("commutes", [...form.commutes, next]);
                  setFocus({ row: next.row });
                }}
              >
                {form.commutes.length === 0 ? "Add a commute location" : "Add another"}
              </button>
            </div>
          )}
        </fieldset>
        {search.uncheckedRequests.length > 0 && (
          <fieldset data-row="unchecked">
            <legend>Can't check</legend>
            {form.uncheckedRequests.length === 0 && <p className="hint">All removed. Apply to update the search.</p>}
            <ul>
              {form.uncheckedRequests.map((request) => (
                <li key={request}>
                  {request}
                  <button
                    type="button"
                    className="remove"
                    aria-label={`Remove ${request}`}
                    onClick={() =>
                      set(
                        "uncheckedRequests",
                        form.uncheckedRequests.filter((each) => each !== request),
                      )
                    }
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          </fieldset>
        )}
        <div className="actions">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="apply">
            Apply
          </button>
        </div>
      </form>
    </dialog>
  );
}
