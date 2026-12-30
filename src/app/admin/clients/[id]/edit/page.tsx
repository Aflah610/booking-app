import Link from "next/link";
import { notFound } from "next/navigation";
import { app } from "@/features/container";
import { clientReference, GENDERS, MARITAL_STATUSES } from "@/features/clients/clients.dto";
import { isDomainError } from "@/features/shared/errors";
import { isoDay, phoneLabel } from "@/lib/format";
import { allowed, requirePermission } from "@/lib/session";
import { Notice } from "@/components/Notice";
import { PhoneField } from "@/components/PhoneField";
import { PageHeader } from "@/components/Shell";
import { changeClientPhoneAction, deleteClientAction, mergeClientAction, updateClientProfileAction } from "../../../actions";

export const dynamic = "force-dynamic";

export default async function EditClientPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const me = await requirePermission("clients.view");
  const { id } = await params;
  const { error } = await searchParams;
  const c = await app().clients.get(id).catch((err) => {
    if (isDomainError(err)) notFound();
    throw err;
  });
  const tz = (await app().settings.get()).timezone;
  const today = isoDay(new Date(), tz);

  const text = (name: keyof typeof c, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div>
      <label className="label" htmlFor={name}>{label}</label>
      <input className="input" id={name} name={name} defaultValue={(c[name] as string | number | null) ?? ""} {...props} />
    </div>
  );
  const choice = (name: "gender" | "maritalStatus", label: string, options: string[]) => (
    <div>
      <label className="label" htmlFor={name}>{label}</label>
      <select className="input" id={name} name={name} defaultValue={c[name] ?? ""}>
        <option value="">Not recorded</option>
        {/* Keep a value typed before these options existed. */}
        {c[name] && !options.includes(c[name]!) && <option value={c[name]!}>{c[name]}</option>}
        {options.map((o) => <option key={o} value={o}>{o}</option>)}
      </select>
    </div>
  );

  return (
    <>
      <Link href={`/admin/clients/${id}`} className="text-sm text-zinc-600 hover:text-black">← {c.name}</Link>
      <div className="mt-4">
        <PageHeader title="Edit client" subtitle={`${clientReference(c.number)} · ${phoneLabel(c.phoneE164)}`} />
      </div>
      <Notice error={error} />
      {allowed(me, "clients.contact") && (
        <form id="phone" action={changeClientPhoneAction.bind(null, id)} className="card mb-8 grid max-w-3xl gap-3 p-5">
          <h2 className="font-semibold">Mobile number</h2>
          <p className="text-sm text-zinc-600">
            Now <span className="font-medium tabular-nums text-black">{c.phoneAsEntered ?? phoneLabel(c.phoneE164)}</span>. Reminders go to this number and the client signs in on the website with it.
          </p>
          <div className="flex flex-wrap items-end gap-3">
            <PhoneField id="phone-new" name="phone" label="New number" required />
            <button className="btn-ghost" type="submit">Change number</button>
          </div>
        </form>
      )}
      <form action={updateClientProfileAction.bind(null, id)} className="grid max-w-3xl gap-8">
        <fieldset className="card grid gap-4 p-5 sm:grid-cols-2">
          <legend className="sr-only">Contact</legend>
          <h2 className="font-semibold sm:col-span-2">Contact</h2>
          {text("name", "Name", { required: true })}
          {text("email", "Email", { type: "email" })}
          <label className="flex items-center gap-3 text-sm sm:col-span-2">
            <input type="checkbox" className="toggle" name="whatsappOptIn" defaultChecked={c.whatsappOptIn} /> WhatsApp updates
          </label>
        </fieldset>

        <fieldset className="card grid gap-4 p-5 sm:grid-cols-2">
          <legend className="sr-only">Personal</legend>
          <h2 className="font-semibold sm:col-span-2">Personal</h2>
          {text("dateOfBirth", "Date of birth", { type: "date", min: "1900-01-01", max: today })}
          {text("age", "Age", { type: "number", min: 1, max: 120, inputMode: "numeric", placeholder: "If the date of birth isn't known" })}
          {choice("gender", "Gender", GENDERS)}
          {choice("maritalStatus", "Marital status", MARITAL_STATUSES)}
          {text("occupation", "Occupation")}
          {text("education", "Education")}
          {text("location", "Current location", { placeholder: "City, state" })}
          {text("languages", "Languages", { placeholder: "e.g. Malayalam, English" })}
          <div className="sm:col-span-2">
            <label className="label" htmlFor="address">Address</label>
            <textarea className="input" id="address" name="address" rows={2} defaultValue={c.address ?? ""} />
          </div>
        </fieldset>

        <fieldset className="card grid gap-4 p-5 sm:grid-cols-3">
          <legend className="sr-only">Emergency contact</legend>
          <h2 className="font-semibold sm:col-span-3">Emergency contact</h2>
          {text("emergencyName", "Name")}
          {text("emergencyRelation", "Relation", { placeholder: "e.g. Spouse" })}
          <PhoneField id="emergencyPhone" name="emergencyPhone" label="Phone" defaultValue={c.emergencyPhone} />
        </fieldset>

        <fieldset className="card grid gap-4 p-5 sm:grid-cols-2">
          <legend className="sr-only">Registration</legend>
          <h2 className="font-semibold sm:col-span-2">Registration</h2>
          <div>
            <label className="label" htmlFor="registeredOn">Registration date</label>
            <input className="input" id="registeredOn" name="registeredOn" type="date" max={today} defaultValue={isoDay(c.createdAt, tz)} />
          </div>
          {text("referralSource", "How they found us", { placeholder: "e.g. Instagram, a friend" })}
          <div>
            <label className="label" htmlFor="consentSignedAt">Therapy consent signed on</label>
            <input className="input" id="consentSignedAt" name="consentSignedAt" type="date" max={today} defaultValue={c.consentSignedAt ? isoDay(c.consentSignedAt, tz) : ""} />
          </div>
          <div className="sm:col-span-2">
            <label className="label" htmlFor="notes">Front-desk notes</label>
            <textarea className="input" id="notes" name="notes" rows={3} defaultValue={c.notes ?? ""} />
            <p className="mt-1.5 text-xs text-zinc-600">Non-clinical only, such as scheduling or payment remarks. Every staff member who can open this client sees it.</p>
          </div>
        </fieldset>

        <div className="flex gap-3">
          <button className="btn" type="submit">Save</button>
          <Link href={`/admin/clients/${id}`} className="btn-ghost">Cancel</Link>
        </div>
      </form>
      {allowed(me, "clients.delete") && (
        <form id="merge" action={mergeClientAction.bind(null, id)} className="card mt-10 grid max-w-3xl gap-3 p-5">
          <h2 className="font-semibold">Merge with another record</h2>
          <p className="text-sm text-zinc-600">
            For the same person saved twice (for example, booked with two mobile numbers). Everything on {clientReference(c.number)}:
            bookings, payments, packages, wallet, case history, psychologists, leads and chats, moves to the record you name here.
            This record then goes to the Bin, and its mobile number is noted on the kept one.
          </p>
          <div className="max-w-xs">
            <label className="label" htmlFor="into">Client ID to keep</label>
            <input className="input" id="into" name="into" autoComplete="off" required placeholder="ML-CL-00355" />
          </div>
          <div><button className="btn" type="submit">Merge into that record</button></div>
        </form>
      )}
      {allowed(me, "clients.delete") && (
        <form id="delete" action={deleteClientAction.bind(null, id)} className="card mt-10 grid max-w-3xl gap-3 border-red-200 p-5">
          <h2 className="font-semibold text-red-700">Delete client</h2>
          <p className="text-sm text-zinc-600">
            {c.name} moves to the <Link href="/admin/clients/bin" className="underline">Bin</Link> and disappears from every list. You can restore them for 30 days;
            after that their name, phone and personal details are wiped. Sessions, payments, credits and the case history are kept as records. Cancel any upcoming sessions first.
          </p>
          <div className="max-w-xs">
            <label className="label" htmlFor="confirm">Type {clientReference(c.number)} to confirm</label>
            <input className="input" id="confirm" name="confirm" autoComplete="off" required />
          </div>
          <div><button className="btn-ghost text-red-700" type="submit">Delete client</button></div>
        </form>
      )}
    </>
  );
}
