import { useEffect, useRef, useState } from "react";
import { type CoveredCity, cityNames } from "../homes/covered-cities.ts";
import {
  type Change,
  type Criteria,
  changeBetween,
  type Priority,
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
  ROOMS_MOST,
  SQUARE_FEET_MOST,
  toCriteria,
  ZIPS_MOST,
} from "../homes/criteria-input.ts";
import { type PropertyType, propertyTypes, type Status } from "../homes/home.ts";

/** Where the editor opens: at one row, from that row's chip, or at the top, from "All filters". */
export type EditorRow = keyof Criteria | "unchecked" | null;

type RangeField = "price" | "beds" | "baths" | "squareFeet";
type RangeForm = { min: string; max: string; priority: Priority };
type ListForm = { text: string; priority: Priority };
type TypesForm = { types: PropertyType[]; priority: Priority };
type Form = Record<RangeField, RangeForm> & {
  city: CoveredCity;
  status: Status;
  zips: ListForm;
  propertyTypes: TypesForm;
  uncheckedRequests: string[];
};

const text = (value: number | undefined) => (value === undefined ? "" : String(value));
const rangeForm = (range: Range | undefined): RangeForm => ({
  min: text(range?.min),
  max: text(range?.max),
  priority: range?.priority ?? "must",
});

function formOf({ criteria, uncheckedRequests }: RefinedSearch): Form {
  const { city, status, price, beds, baths, squareFeet, zips, propertyTypes: types } = criteria;
  return {
    city,
    status,
    price: rangeForm(price),
    beds: rangeForm(beds),
    baths: rangeForm(baths),
    squareFeet: rangeForm(squareFeet),
    zips: { text: zips?.codes.join(", ") ?? "", priority: zips?.priority ?? "must" },
    propertyTypes: { types: types?.types ?? [], priority: types?.priority ?? "must" },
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
  };
}

// What each row takes, said to the person when the schema rejects that row.
const rules: Partial<Record<keyof Criteria, string>> = {
  price: "Check the price: whole dollars above $0, the lowest at most the highest.",
  beds: `Check the beds: whole numbers from 0 to ${ROOMS_MOST}, the fewest at most the most.`,
  baths: `Check the baths: whole or half baths from 0 to ${ROOMS_MOST}, the fewest at most the most.`,
  squareFeet: `Check the square feet: whole numbers from 1 to ${SQUARE_FEET_MOST.toLocaleString("en-US")}, the smallest at most the largest.`,
  zips: `Check the ZIPs: 5-digit codes, at most ${ZIPS_MOST}.`,
};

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
  const [invalid, setInvalid] = useState<Set<keyof Criteria>>(new Set());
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
      setInvalid(new Set(parsed.error.issues.map(({ path }) => path[0] as keyof Criteria)));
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

  const priority = (value: Priority, onChange: (value: Priority) => void) => (
    <label>
      Priority
      <select value={value} onChange={(event) => onChange(event.target.value as Priority)}>
        <option value="must">Must-have</option>
        <option value="nice">Nice-to-have</option>
      </select>
    </label>
  );
  const problem = (field: keyof Criteria) =>
    invalid.has(field) && (
      <p className="problem" role="alert">
        {rules[field]}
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
          <fieldset key={field} data-row={field} aria-invalid={invalid.has(field)}>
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
        <fieldset data-row="zips" aria-invalid={invalid.has("zips")}>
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
        {search.uncheckedRequests.length > 0 && (
          <fieldset data-row="unchecked">
            <legend>Can't check</legend>
            {form.uncheckedRequests.length === 0 && <p className="hint">All removed.</p>}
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
