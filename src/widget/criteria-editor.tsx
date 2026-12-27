import { useEffect, useRef, useState } from "react";
import { type CoveredCity, cityNames } from "../homes/covered-cities.ts";
import {
  type Change,
  type CriterionId,
  changeBetween,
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

/** Where the editor opens: at one row, from that row's chip, or at the top, from "All filters". */
export type EditorRow = CriterionId | "unchecked" | null;

type RangeField = "price" | "beds" | "baths" | "squareFeet";
type RangeForm = { min: string; max: string; priority: Priority };
type ListForm = { text: string; priority: Priority };
type PlaceForm = { miles: string; priority: Priority };
type TypesForm = { types: PropertyType[]; priority: Priority };
type Form = Record<RangeField, RangeForm> & {
  city: CoveredCity;
  status: Status;
  zips: ListForm;
  propertyTypes: TypesForm;
  nearby: Record<PlaceKind, PlaceForm>;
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

function formOf({ criteria, uncheckedRequests }: RefinedSearch): Form {
  const { city, status, price, beds, baths, squareFeet, zips, propertyTypes: types, nearby } = criteria;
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
function problemOf({ code, path }: { code: string; path: PropertyKey[] }, form: Form): [CriterionId, string] | null {
  const field = path[0];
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
  at,
  onApply,
  onClose,
}: {
  search: RefinedSearch;
  at: EditorRow;
  onApply: (search: RefinedSearch, change: Change) => void;
  onClose: () => void;
}) {
  const [form, setForm] = useState(() => formOf(search));
  const [problems, setProblems] = useState<Partial<Record<CriterionId, string>>>({});
  const dialog = useRef<HTMLDialogElement>(null);

  // A native modal dialog, so the platform holds keyboard focus inside it and makes the panel behind it inert. It opens
  // with focus in the row its chip shows, or on the first field from "All filters".
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
    const place = dialog.current?.querySelector(`[data-row="${at ?? "city"}"]`);
    place?.querySelector<HTMLElement>("input, select, button")?.focus();
  }, [at]);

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
    const criteria = toCriteria(form.city, parsed.data);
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
  const problem = (field: CriterionId) =>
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
        <fieldset data-row="city">
          <legend>City</legend>
          <select
            aria-label="City"
            value={form.city}
            // A ZIP belongs to one city, so a new City starts with no ZIPs (the owner's decision in #54).
            onChange={(event) =>
              setForm((last) => ({
                ...last,
                city: event.target.value as CoveredCity,
                zips: { text: "", priority: last.zips.priority },
              }))
            }
          >
            {cityNames.map((city) => (
              <option key={city} value={city}>
                {city}
              </option>
            ))}
          </select>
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
