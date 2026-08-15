import {
  createContext,
  type FormEvent,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  ArrowLeftIcon,
  BellIcon,
  CalendarIcon,
  CheckCircledIcon,
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ClockIcon,
  Cross2Icon,
  DashboardIcon,
  GearIcon,
  LockClosedIcon,
  PersonIcon,
  PlusIcon,
  ReaderIcon,
  Share2Icon,
} from "@radix-ui/react-icons";
import {
  FlowStack,
  KeyboardInput,
  KeyboardTextarea,
  MobileScroll,
  useKeyboard,
  type FlowControls,
  type FlowScreen,
} from "./mobile";
import {
  formatGhs,
  hasConfirmedConflict,
  mergePendingRequest,
  nextBookableDates,
  transitionBooking,
  type Booking,
  type BookingStatus,
} from "./domain";
import {
  backendConfigured,
  createBooking,
  getAvailableSlots,
  signIn as signInWithSupabase,
  updateBookingStatus,
} from "./supabase";

const storageKey = "craftslot.demo.bookings";
const serviceId = import.meta.env.VITE_DEMO_SERVICE_ID ?? "22222222-2222-4222-8222-222222222222";
const demoTimes = ["10:00", "11:30", "14:00", "17:00"];

const initialBookings: Booking[] = [
  {
    id: "demo-pending-1",
    customerName: "Ama Mensah",
    serviceName: "Signature cut",
    startsAt: "2026-08-15T11:30:00Z",
    durationMinutes: 45,
    pricePesewas: 8500,
    status: "pending",
    note: "Low fade, please keep the top full.",
  },
  {
    id: "demo-confirmed-1",
    customerName: "Kojo Asare",
    serviceName: "Classic cut",
    startsAt: "2026-08-15T09:00:00Z",
    durationMinutes: 45,
    pricePesewas: 7000,
    status: "confirmed",
  },
];

type CraftSlotContextValue = {
  bookings: Booking[];
  note: string;
  selectedDate: string;
  selectedTime: string;
  user: { name: string; email: string } | null;
  setNote: (value: string) => void;
  setSelectedDate: (value: string) => void;
  setSelectedTime: (value: string) => void;
  signIn: (email: string, password: string) => Promise<void>;
  useDemoAccount: () => void;
  submit: () => Promise<Booking>;
  setStatus: (id: string, status: BookingStatus) => Promise<void>;
};

const CraftSlotContext = createContext<CraftSlotContextValue | null>(null);

function useCraftSlot() {
  const value = useContext(CraftSlotContext);
  if (!value) throw new Error("useCraftSlot must be used inside CraftSlotProvider");
  return value;
}

function useTextBlur() {
  const keyboard = useKeyboard();
  return () => window.setTimeout(() => {
    resetPhoneScroll();
    if (!document.activeElement?.matches("input, textarea")) {
      keyboard.hide();
    }
  });
}

function resetPhoneScroll() {
  const screen = document.querySelector<HTMLElement>("[data-phone-screen]");
  if (screen) screen.scrollTop = 0;
}

function readBookings() {
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey) ?? "null") as Booking[] | null;
    return Array.isArray(stored) ? stored : initialBookings;
  } catch {
    return initialBookings;
  }
}

function CraftSlotProvider({ children }: { children: ReactNode }) {
  const [bookings, setBookings] = useState<Booking[]>(readBookings);
  const [selectedDate, setSelectedDate] = useState(() => nextBookableDates()[0][2]);
  const [selectedTime, setSelectedTime] = useState("10:00");
  const [note, setNote] = useState("");
  const [user, setUser] = useState<{ name: string; email: string } | null>(null);

  useEffect(() => {
    const screen = document.querySelector<HTMLElement>("[data-phone-screen]");
    if (!screen) return;
    const keepRuntimeViewportFixed = () => {
      screen.scrollTop = 0;
      screen.scrollLeft = 0;
    };
    keepRuntimeViewportFixed();
    screen.addEventListener("scroll", keepRuntimeViewportFixed, { passive: true });
    return () => screen.removeEventListener("scroll", keepRuntimeViewportFixed);
  }, []);
  useEffect(() => localStorage.setItem(storageKey, JSON.stringify(bookings)), [bookings]);

  const signIn = async (email: string, password: string) => {
    if (!email.includes("@") || password.length < 6) {
      throw new Error("Enter a valid email and a password of at least 6 characters.");
    }
    if (backendConfigured) await signInWithSupabase(email, password);
    setUser({ name: email.split("@")[0].replace(/[._-]/g, " "), email });
  };

  const useDemoAccount = () => setUser({ name: "Ama Mensah", email: "ama@craftslot.demo" });

  const submit = async () => {
    if (!user) throw new Error("Sign in before sending a request.");
    if (!selectedTime) throw new Error("Choose an available time.");
    const startsAt = `${selectedDate}T${selectedTime}:00Z`;
    const remote = backendConfigured ? await createBooking(serviceId, startsAt, note.trim()) : null;
    const booking: Booking = {
      id: remote?.id ?? `demo-${Date.now()}`,
      customerName: user.name.replace(/\b\w/g, (letter) => letter.toUpperCase()),
      serviceName: "Signature cut",
      startsAt,
      durationMinutes: 45,
      pricePesewas: 8500,
      status: "pending",
      note: note.trim() || undefined,
    };
    setBookings((current) => mergePendingRequest(current, booking));
    return booking;
  };

  const setStatus = async (id: string, status: BookingStatus) => {
    const current = bookings.find((booking) => booking.id === id);
    if (!current) throw new Error("Booking not found.");
    const next = transitionBooking(current, status);
    if (status === "confirmed" && hasConfirmedConflict(next, bookings)) {
      throw new Error("This time overlaps another confirmed booking.");
    }
    if (backendConfigured && !id.startsWith("demo-")) await updateBookingStatus(id, status);
    setBookings((items) => items.map((item) => (item.id === id ? next : item)));
  };

  return (
    <CraftSlotContext.Provider
      value={{ bookings, note, selectedDate, selectedTime, user, setNote, setSelectedDate, setSelectedTime, signIn, useDemoAccount, submit, setStatus }}
    >
      {children}
    </CraftSlotContext.Provider>
  );
}

function Logo({ compact = false }: { compact?: boolean }) {
  return <img className={compact ? "brand-logo brand-logo--compact" : "brand-logo"} src="/brand/craftslot-logo.png" alt="CraftSlot" draggable={false} />;
}

function BusinessSummary({ small = false }: { small?: boolean }) {
  return (
    <div className={small ? "business-summary business-summary--small" : "business-summary"}>
      <img className="business-avatar" src="/brand/kwames-cuts-avatar.png" alt="Kwame's Cuts scissors emblem" />
      <div>
        <h1>Kwame&apos;s Cuts</h1>
        <p>Signature cut <span aria-hidden="true">·</span> 45 min <span aria-hidden="true">·</span> GHS 85</p>
      </div>
    </div>
  );
}

function BookingScreen() {
  const { selectedDate, selectedTime, setSelectedDate, setSelectedTime } = useCraftSlot();
  const [offsetWeeks, setOffsetWeeks] = useState(0);
  const [times, setTimes] = useState(demoTimes);
  const [availabilityMessage, setAvailabilityMessage] = useState(backendConfigured ? "Checking availability…" : "");
  const dates = useMemo(() => nextBookableDates(new Date(), offsetWeeks), [offsetWeeks]);
  const month = new Intl.DateTimeFormat("en-GH", { month: "long", year: "numeric", timeZone: "Africa/Accra" })
    .format(new Date(`${dates[0][2]}T12:00:00Z`));

  useEffect(() => {
    if (!dates.some(([, , iso]) => iso === selectedDate)) setSelectedDate(dates[0][2]);
  }, [dates, selectedDate, setSelectedDate]);

  useEffect(() => {
    if (!backendConfigured) return;
    let active = true;
    setAvailabilityMessage("Checking availability…");
    void getAvailableSlots(serviceId, selectedDate)
      .then((slots) => {
        if (!active) return;
        const liveTimes = slots.map((slot) => new Intl.DateTimeFormat("en-GB", {
          hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Africa/Accra",
        }).format(new Date(slot.starts_at)));
        const available = demoTimes.filter((time) => liveTimes.includes(time));
        setTimes(available);
        setSelectedTime(available.includes(selectedTime) ? selectedTime : (available[0] ?? ""));
        setAvailabilityMessage(available.length ? "" : "No available times on this date.");
      })
      .catch(() => {
        if (!active) return;
        setTimes([]);
        setSelectedTime("");
        setAvailabilityMessage("Availability could not be loaded. Try another date.");
      });
    return () => { active = false; };
  }, [selectedDate]);

  return (
    <MobileScroll className="app-screen booking-screen">
      <main className="screen-content booking-content" aria-label="Choose appointment time">
        <Logo />
        <BusinessSummary />
        <section className="step-block" aria-label="Booking progress, step 2 of 3">
          <div className="step-row"><span className="step-icon"><CalendarIcon /></span><strong>Time</strong><span aria-hidden="true">·</span><span>2 of 3</span></div>
          <div className="progress-track"><span /></div>
        </section>
        <section className="booking-section date-section" aria-labelledby="date-heading">
          <h2 id="date-heading">Choose a date</h2>
          <div className="month-row">
            <button className="icon-button" disabled={offsetWeeks === 0} type="button" aria-label="Previous week" onClick={() => setOffsetWeeks((value) => Math.max(0, value - 1))}><ChevronLeftIcon /></button>
            <strong>{month}</strong>
            <button className="icon-button" type="button" aria-label="Next week" onClick={() => setOffsetWeeks((value) => value + 1)}><ChevronRightIcon /></button>
          </div>
          <div className="date-grid" role="list" aria-label="Available dates">
            {dates.map(([day, date, iso]) => (
              <button className="date-option" data-selected={selectedDate === iso ? "true" : "false"} key={iso} onClick={() => setSelectedDate(iso)} type="button" aria-label={`${day}, August ${date}, 2026`}>
                <span>{day}</span><strong>{date}</strong>
              </button>
            ))}
          </div>
        </section>
        <section className="booking-section time-section" aria-labelledby="time-heading">
          <h2 id="time-heading">Choose a time</h2>
          <fieldset className="time-list">
            <legend className="sr-only">Available appointment times</legend>
            {times.map((time) => (
              <label className="time-option" data-selected={selectedTime === time ? "true" : "false"} key={time}>
                <input type="radio" name="time" value={time} checked={selectedTime === time} onChange={() => setSelectedTime(time)} />
                <span>{formatTime(time)}</span>
              </label>
            ))}
          </fieldset>
          {availabilityMessage ? <p className="demo-note" role="status">{availabilityMessage}</p> : null}
        </section>
        <p className="trust-note"><CheckCircledIcon /> The artisan confirms each request before it is booked.</p>
      </main>
    </MobileScroll>
  );
}

function BookingFooter({ flow }: { flow: FlowControls }) {
  const { user } = useCraftSlot();
  return <div className="action-footer"><button className="primary-button" type="button" onClick={() => flow.push(user ? reviewScreen : authScreen)}>Continue</button></div>;
}

function AppHeader({ flow, title }: { flow: FlowControls; title: string }) {
  return <div className="app-header"><button className="header-back" type="button" aria-label="Go back" onClick={() => flow.pop()}><ArrowLeftIcon /></button><span>{title}</span><Logo compact /></div>;
}

function AuthScreen({ flow }: { flow: FlowControls }) {
  const { signIn, useDemoAccount } = useCraftSlot();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const onTextBlur = useTextBlur();

  const submit = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true); setError("");
    try { await signIn(email, password); flow.replace(reviewScreen); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Sign in failed."); }
    finally { setBusy(false); }
  };
  const demo = () => { useDemoAccount(); flow.replace(reviewScreen); };

  return (
    <MobileScroll className="app-screen"><main className="screen-content form-screen">
      <div className="eyebrow"><LockClosedIcon /> Account required</div><h1>Save your booking request</h1>
      <p className="lede">Sign in so Kwame can identify your request and you can follow its status.</p>
      <form className="auth-form" onSubmit={submit}>
        <label className="field"><span>Email address</span><KeyboardInput autoComplete="email" inputMode="email" name="email" placeholder="you@example.com" type="email" value={email} onBlur={onTextBlur} onChange={(event) => setEmail(event.target.value)} /></label>
        <label className="field"><span>Password</span><KeyboardInput autoComplete="current-password" minLength={6} name="password" placeholder="At least 6 characters" type="password" value={password} onBlur={onTextBlur} onChange={(event) => setPassword(event.target.value)} /></label>
        {error ? <p className="form-error" role="alert">{error}</p> : null}
        <button className="primary-button" disabled={busy} type="submit">{busy ? "Signing in…" : "Sign in"}</button>
      </form>
      {!backendConfigured ? <><div className="or-divider"><span>or</span></div>
        <button className="secondary-button" type="button" onClick={demo}>Continue with demo account</button>
        <p className="demo-note">Demo mode stores sample bookings only in this browser.</p></> :
        <p className="demo-note">Use the examiner account supplied with the submission.</p>}
    </main></MobileScroll>
  );
}

function ReviewScreen() {
  const { note, selectedDate, selectedTime, setNote, user } = useCraftSlot();
  const onTextBlur = useTextBlur();
  return (
    <MobileScroll className="app-screen"><main className="screen-content review-screen">
      <div className="eyebrow"><ReaderIcon /> Step 3 of 3</div><h1>Review your request</h1>
      <p className="lede">Kwame will confirm this time before it becomes a reserved appointment.</p>
      <BusinessSummary small />
      <dl className="review-list"><div><dt>Date</dt><dd>{formatDate(selectedDate)}</dd></div><div><dt>Time</dt><dd>{formatTime(selectedTime)}</dd></div><div><dt>Customer</dt><dd>{user?.name ?? "Signed-in customer"}</dd></div><div><dt>Price</dt><dd>{formatGhs(8500)}</dd></div></dl>
      <label className="field note-field"><span>Note for Kwame <em>Optional</em></span><KeyboardTextarea maxLength={240} placeholder="Anything the artisan should know?" rows={3} value={note} onBlur={onTextBlur} onChange={(event) => setNote(event.target.value)} /><small>{note.length}/240</small></label>
      <p className="secure-note"><LockClosedIcon /> Your contact details are visible only to the artisan handling this request.</p>
    </main></MobileScroll>
  );
}

function ReviewFooter({ flow }: { flow: FlowControls }) {
  const { submit } = useCraftSlot();
  const keyboard = useKeyboard();
  const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  const send = async () => {
    keyboard.hide();
    resetPhoneScroll();
    setBusy(true); setError("");
    try { await submit(); flow.replace(successScreen); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "The request could not be sent."); }
    finally { setBusy(false); }
  };
  return <div className="action-footer action-footer--stacked">{error ? <span className="footer-error" role="alert">{error}</span> : null}<button className="primary-button" disabled={busy} type="button" onPointerDown={() => { if (!busy) void send(); }} onClick={() => { if (!busy) void send(); }}>{busy ? "Sending…" : "Send request"}</button></div>;
}

function SuccessScreen({ flow }: { flow: FlowControls }) {
  const { selectedDate, selectedTime } = useCraftSlot();
  return (
    <MobileScroll className="app-screen"><main className="screen-content success-screen">
      <span className="success-icon"><CheckIcon /></span><p className="eyebrow">Request sent</p><h1>Kwame has your request</h1>
      <p className="lede">You&apos;ll see the result in My bookings after the artisan confirms or declines it.</p>
      <div className="success-card"><BusinessSummary small /><div className="success-time"><CalendarIcon /> {formatDate(selectedDate)} <span>·</span> <ClockIcon /> {formatTime(selectedTime)}</div><span className="status-chip" data-status="pending">Pending confirmation</span></div>
      <button className="primary-button" type="button" onClick={() => flow.replace(customerBookingsScreen)}>View my bookings</button>
      <button className="secondary-button" type="button" onClick={() => flow.push(artisanDashboardScreen)}>Open artisan demo</button>
      <button className="text-button" type="button"><Share2Icon /> Share Kwame&apos;s booking link</button>
    </main></MobileScroll>
  );
}

function CustomerBookingsScreen({ flow }: { flow: FlowControls }) {
  const { bookings } = useCraftSlot();
  const upcoming = bookings.filter((item) => item.status === "pending" || item.status === "confirmed");
  return (
    <MobileScroll className="app-screen"><main className="screen-content list-screen">
      <div className="screen-title-row"><div><p className="eyebrow">Customer</p><h1>My bookings</h1></div><button className="avatar-button" type="button" aria-label="Account"><PersonIcon /></button></div>
      <div className="filter-row" role="tablist" aria-label="Booking filters"><button className="filter-chip" data-active="true" role="tab" type="button">Upcoming</button><button className="filter-chip" role="tab" type="button">Past</button></div>
      <div className="booking-cards">
        {upcoming.map((booking) => <article className="booking-card" key={booking.id}>
          <div className="booking-card-top"><img src="/brand/kwames-cuts-avatar.png" alt="" /><div><h2>{booking.serviceName}</h2><p>Kwame&apos;s Cuts</p></div><StatusChip status={booking.status} /></div>
          <p className="booking-when"><CalendarIcon /> {formatDate(booking.startsAt.slice(0, 10))} <span>·</span> <ClockIcon /> {formatTime(booking.startsAt.slice(11, 16))}</p>
          <button className="card-link" type="button">View details <ChevronRightIcon /></button>
        </article>)}
      </div>
      <button className="primary-button" type="button" onClick={() => flow.replace(bookingScreen)}>Book another time</button>
      <button className="secondary-button" type="button" onClick={() => flow.push(artisanDashboardScreen)}>Open artisan demo</button>
    </main></MobileScroll>
  );
}

function StatusChip({ status }: { status: BookingStatus }) {
  return <span className="status-chip" data-status={status}>{status === "pending" ? "Pending" : status[0].toUpperCase() + status.slice(1)}</span>;
}

function ArtisanDashboardScreen() {
  const { bookings, setStatus } = useCraftSlot();
  const [tab, setTab] = useState<"overview" | "schedule" | "services">("overview");
  const [message, setMessage] = useState("");
  const demoBookings = bookings.filter((booking) => booking.id.startsWith("demo-"));
  const pending = demoBookings.filter((booking) => booking.status === "pending");
  const act = async (id: string, status: "confirmed" | "declined") => {
    setMessage("");
    try { await setStatus(id, status); setMessage(status === "confirmed" ? "Booking confirmed." : "Request declined."); }
    catch (cause) { setMessage(cause instanceof Error ? cause.message : "Could not update the booking."); }
  };
  return (
    <MobileScroll className="app-screen artisan-screen"><main className="screen-content dashboard-screen">
      <div className="dashboard-header"><div><p className="eyebrow">Good morning, Kwame</p><h1>Today&apos;s craft, organised.</h1></div><button className="avatar-button avatar-button--clay" type="button" aria-label="Notifications"><BellIcon /></button></div>
      <div className="dashboard-tabs" role="tablist" aria-label="Artisan workspace">
        {(["overview", "schedule", "services"] as const).map((item) => <button key={item} type="button" role="tab" aria-selected={tab === item} data-active={tab === item ? "true" : "false"} onClick={() => setTab(item)}>{item === "overview" ? <DashboardIcon /> : item === "schedule" ? <CalendarIcon /> : <GearIcon />}{item[0].toUpperCase() + item.slice(1)}</button>)}
      </div>
      {message ? <p className="dashboard-message" role="status">{message}</p> : null}
      {tab === "overview" ? <>
        <section className="metric-grid" aria-label="Booking summary"><article><span>Needs attention</span><strong>{pending.length}</strong><small>pending request{pending.length === 1 ? "" : "s"}</small></article><article><span>Confirmed today</span><strong>{demoBookings.filter((item) => item.status === "confirmed").length}</strong><small>appointments</small></article></section>
        <section className="dashboard-section"><div className="section-heading"><div><p className="eyebrow">Action queue</p><h2>Pending requests</h2></div><span>{pending.length}</span></div>
          {pending.length ? pending.map((booking) => <article className="request-card" key={booking.id}>
            <div className="request-top"><span className="customer-monogram">{initials(booking.customerName)}</span><div><h3>{booking.customerName}</h3><p>{booking.serviceName} · {booking.durationMinutes} min</p></div><strong>{formatGhs(booking.pricePesewas)}</strong></div>
            <p className="request-time"><CalendarIcon /> {formatDate(booking.startsAt.slice(0, 10))} <span>·</span> <ClockIcon /> {formatTime(booking.startsAt.slice(11, 16))}</p>
            {booking.note ? <blockquote>“{booking.note}”</blockquote> : null}
            <div className="request-actions"><button className="decline-button" type="button" onClick={() => act(booking.id, "declined")}><Cross2Icon /> Decline</button><button className="confirm-button" type="button" onClick={() => act(booking.id, "confirmed")}><CheckIcon /> Confirm</button></div>
          </article>) : <div className="empty-state"><CheckCircledIcon /><h3>All caught up</h3><p>No booking request needs a decision.</p></div>}
        </section>
      </> : null}
      {tab === "schedule" ? <section className="dashboard-section"><div className="section-heading"><div><p className="eyebrow">Africa/Accra</p><h2>Weekly hours</h2></div><button className="round-add" type="button" aria-label="Add time off"><PlusIcon /></button></div>
        <div className="hours-list">{["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"].map((day) => <div key={day}><strong>{day}</strong><span>9:00 AM – 6:00 PM</span></div>)}<div><strong>Saturday</strong><span>10:00 AM – 4:00 PM</span></div><div className="closed"><strong>Sunday</strong><span>Closed</span></div></div>
        <article className="time-off-card"><CalendarIcon /><div><strong>Founders&apos; Day</strong><span>5 August · All day</span></div><button type="button">Edit</button></article>
      </section> : null}
      {tab === "services" ? <section className="dashboard-section"><div className="section-heading"><div><p className="eyebrow">Public menu</p><h2>Services</h2></div><button className="round-add" type="button" aria-label="Add service"><PlusIcon /></button></div>
        <article className="service-card"><img src="/brand/kwames-cuts-avatar.png" alt="" /><div><h3>Signature cut</h3><p>45 min · GHS 85</p></div><span className="status-chip" data-status="confirmed">Active</span></article>
        <article className="service-card"><span className="service-icon"><ClockIcon /></span><div><h3>Classic cut</h3><p>45 min · GHS 70</p></div><span className="status-chip" data-status="confirmed">Active</span></article>
        <button className="secondary-button" type="button"><Share2Icon /> Copy public booking link</button>
      </section> : null}
    </main></MobileScroll>
  );
}

const bookingScreen: FlowScreen = { id: "booking", footer: (flow) => <BookingFooter flow={flow} />, footerHeight: 92, render: () => <BookingScreen /> };
const authScreen: FlowScreen = { id: "auth", header: (flow) => <AppHeader flow={flow} title="Sign in" />, headerHeight: 54, render: (flow) => <AuthScreen flow={flow} /> };
const reviewScreen: FlowScreen = { id: "review", header: (flow) => <AppHeader flow={flow} title="Review" />, headerHeight: 54, footer: (flow) => <ReviewFooter flow={flow} />, footerHeight: 92, render: () => <ReviewScreen /> };
const successScreen: FlowScreen = { id: "success", header: (flow) => <AppHeader flow={flow} title="Request sent" />, headerHeight: 54, render: (flow) => <SuccessScreen flow={flow} /> };
const customerBookingsScreen: FlowScreen = { id: "customer-bookings", header: (flow) => <AppHeader flow={flow} title="My bookings" />, headerHeight: 54, render: (flow) => <CustomerBookingsScreen flow={flow} /> };
const artisanDashboardScreen: FlowScreen = { id: "artisan-dashboard", header: (flow) => <AppHeader flow={flow} title="Artisan workspace" />, headerHeight: 54, render: () => <ArtisanDashboardScreen /> };

function formatDate(value: string) {
  return new Intl.DateTimeFormat("en-GH", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Accra" }).format(new Date(`${value}T12:00:00Z`));
}
function formatTime(value: string) {
  const [hours, minutes] = value.split(":").map(Number); const suffix = hours >= 12 ? "PM" : "AM";
  return `${hours % 12 || 12}:${String(minutes).padStart(2, "0")} ${suffix}`;
}
function initials(value: string) { return value.split(/\s+/).map((word) => word[0]).join("").slice(0, 2).toUpperCase(); }

export default function Prototype() {
  return <CraftSlotProvider><FlowStack initial={bookingScreen} /></CraftSlotProvider>;
}
