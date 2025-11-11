// script.js - frontend for Smart Interview Scheduler (major project)
// Uses backend API at /api/bookings if available, otherwise falls back to localStorage

const API_BASE = 'http://localhost:4000/api'; // change if hosted
const STORAGE_KEY = 'sis_bookings_v1';

// DOM refs
const scheduleForm = document.getElementById('scheduleForm');
const bookingsListEl = document.getElementById('bookingsList');
const dayViewEl = document.getElementById('dayView');
const exportBtn = document.getElementById('exportBtn');
const clearAllBtn = document.getElementById('clearAllBtn');
const formMessage = document.getElementById('formMessage');
const calendarDate = document.getElementById('calendarDate');
const dateInput = document.getElementById('date');
const clearFormBtn = document.getElementById('clearForm');

// modal
const editModal = document.getElementById('editModal');
const modalContent = document.getElementById('modalContent');
const closeModal = document.getElementById('closeModal');

// utility: fetch wrapper with fallback
async function apiFetch(path, opts = {}) {
  try {
    const res = await fetch(API_BASE + path, opts);
    if (!res.ok) {
      // bubble specific backend message
      const text = await res.text().catch(()=>null);
      throw new Error(text || 'Network error');
    }
    return res.json();
  } catch (err) {
    // fallback to localStorage if backend unreachable
    console.warn('API unavailable, using fallback. Error:', err.message);
    return null;
  }
}

// local storage helpers
function loadLocalBookings(){ try{ return JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]'); }catch(e){ return []; } }
function saveLocalBookings(b){ localStorage.setItem(STORAGE_KEY, JSON.stringify(b)); }

// format functions
function fmt(dt) { return new Date(dt).toLocaleString(); }
function startOfDayIso(dateStr){ const d = new Date(dateStr); d.setHours(0,0,0,0); return d.toISOString(); }
function endOfDayIso(dateStr){ const d = new Date(dateStr); d.setHours(23,59,59,999); return d.toISOString(); }

// conflict check (array)
function hasConflictLocal(bookings, newStartIso, newEndIso, ignoreId=null){
  const ns = new Date(newStartIso).getTime();
  const ne = new Date(newEndIso).getTime();
  return bookings.some(b=>{
    if (ignoreId && b.id === ignoreId) return false;
    const s = new Date(b.start).getTime();
    const e = new Date(b.end).getTime();
    return ns < e && s < ne;
  });
}

// load bookings from backend if available, else local
async function loadBookings() {
  const res = await apiFetch('/bookings');
  if (res) return res;
  return loadLocalBookings();
}

// save booking (tries backend, else local)
async function createBooking(payload) {
  const res = await apiFetch('/bookings', { method:'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify(payload) });
  if (res) return res;
  // fallback: local
  const b = { id: 'b_' + Date.now().toString(36), ...payload, createdAt: new Date().toISOString() };
  const arr = loadLocalBookings();
  arr.push(b);
  saveLocalBookings(arr);
  return b;
}

// update (put)
async function updateBooking(id, payload) {
  const res = await apiFetch('/bookings/' + id, { method:'PUT', headers: {'Content-Type':'application/json'}, body: JSON.stringify(payload) });
  if (res) return res;
  // fallback local
  const arr = loadLocalBookings();
  const idx = arr.findIndex(x=>x.id===id);
  if (idx !== -1) {
    arr[idx] = {...arr[idx], ...payload, updatedAt: new Date().toISOString()};
    saveLocalBookings(arr);
    return arr[idx];
  }
  return null;
}

// delete
async function deleteBooking(id) {
  const res = await apiFetch('/bookings/' + id, { method:'DELETE' });
  if (res !== null) return true;
  // fallback local
  const arr = loadLocalBookings().filter(x=>x.id!==id);
  saveLocalBookings(arr);
  return true;
}

// UI render
async function renderBookings(dateFilter=null) {
  const bookings = await loadBookings();
  bookingsListEl.innerHTML = '';
  if (!bookings || bookings.length===0) {
    bookingsListEl.innerHTML = '<li class="small">No bookings yet.</li>';
  } else {
    bookings.sort((a,b)=> new Date(a.start)-new Date(b.start));
    bookings.forEach(b=>{
      const li = document.createElement('li');
      li.className = 'booking-item';
      li.innerHTML = `
        <div>
          <div class="booking-meta"><strong>${escapeHtml(b.role)}</strong> <span class="small"> - ${escapeHtml(b.interviewer||'No interviewer')}</span></div>
          <div class="small">${fmt(b.start)} → ${fmt(b.end)}</div>
          <div class="small">${escapeHtml(b.notes||'')}</div>
        </div>
        <div style="display:flex;gap:8px">
          <button class="btn ghost" data-edit="${b.id}">Edit</button>
          <button class="btn ghost" data-del="${b.id}">Delete</button>
        </div>
      `;
      bookingsListEl.appendChild(li);
    });
  }

  // day view (if dateFilter provided)
  renderDayView(bookings, dateFilter || calendarDate.value || new Date().toISOString().slice(0,10));
}

// day view: shows time slots and highlights bookings for the day
function renderDayView(bookings, dateIso) {
  const date = dateIso.slice(0,10);
  const dayStart = new Date(date + 'T00:00:00');
  const slots = [];
  dayViewEl.innerHTML = '';

  // find bookings for day
  const dayBookings = bookings.filter(b => {
    return new Date(b.start) >= new Date(date + 'T00:00:00') && new Date(b.start) <= new Date(date + 'T23:59:59');
  }).sort((a,b)=> new Date(a.start)-new Date(b.start));

  // simple visual list
  if (dayBookings.length === 0) {
    dayViewEl.innerHTML = '<div class="small muted">No interviews scheduled for this day.</div>';
    return;
  }
  dayBookings.forEach(b=>{
    const slot = document.createElement('div');
    slot.className = 'time-slot booked';
    slot.innerHTML = `<div><strong>${escapeHtml(b.role)}</strong><div class="small">${escapeHtml(b.interviewer||'')}</div></div>
                      <div class="small">${new Date(b.start).toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'})} - ${new Date(b.end).toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'})}</div>`;
    dayViewEl.appendChild(slot);
  });
}

// helper escape
function escapeHtml(s=''){ return String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;'); }

// handle form submit (create or edit)
scheduleForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const role = document.getElementById('role').value.trim();
  const dateVal = document.getElementById('date').value;
  const startTimeVal = document.getElementById('startTime').value;
  const duration = Number(document.getElementById('duration').value);
  const interviewer = document.getElementById('interviewer').value.trim();
  const notes = document.getElementById('notes').value.trim();

  if (!role || !dateVal || !startTimeVal || !duration) { formMessage.textContent = 'Please fill the required fields.'; return; }

  const startIso = new Date(dateVal + 'T' + startTimeVal + ':00').toISOString();
  const endIsoDate = new Date(startIso);
  endIsoDate.setMinutes(endIsoDate.getMinutes() + duration);
  const endIso = endIsoDate.toISOString();

  // conflict check (local) before call
  const all = await loadBookings();
  const editingId = scheduleForm.dataset.editId || null;
  if (hasConflictLocal(all, startIso, endIso, editingId)) {
    formMessage.textContent = 'Conflict detected: overlapping booking.';
    return;
  }

  const payload = { role, start: startIso, end: endIso, duration, interviewer, notes };

  try {
    if (editingId) {
      const updated = await updateBooking(editingId, payload);
      if (!updated) throw new Error('Could not update (backend/local failed).');
      formMessage.textContent = 'Booking updated.';
      delete scheduleForm.dataset.editId;
    } else {
      const created = await createBooking(payload);
      if (!created) throw new Error('Could not create booking.');
      formMessage.textContent = 'Booking created.';
    }
    scheduleForm.reset();
    renderBookings();
    setTimeout(()=>formMessage.textContent='', 3000);
  } catch (err) {
    formMessage.textContent = 'Save failed: ' + err.message;
  }
});

// helper populate form for edit (opens modal)
async function openEditModal(id) {
  // load bookings
  const bookings = await loadBookings();
  const b = bookings.find(x=>x.id === id);
  if (!b) return alert('Booking not found');
  // set form for edit
  document.getElementById('role').value = b.role;
  document.getElementById('date').value = b.start.slice(0,10);
  document.getElementById('startTime').value = b.start.slice(11,16);
  document.getElementById('duration').value = b.duration;
  document.getElementById('interviewer').value = b.interviewer || '';
  document.getElementById('notes').value = b.notes || '';
  scheduleForm.dataset.editId = id;
  formMessage.textContent = 'Editing booking — submit to update.';
  // smooth scroll into view
  document.getElementById('schedule').scrollIntoView({behavior:'smooth'});
}

// delegate edit/delete clicks
bookingsListEl.addEventListener('click', (e)=>{
  const editId = e.target.getAttribute('data-edit');
  const delId = e.target.getAttribute('data-del');
  if (editId) openEditModal(editId);
  if (delId) {
    if (!confirm('Delete this booking?')) return;
    deleteBooking(delId).then(()=>renderBookings());
  }
});

// export
exportBtn.addEventListener('click', async ()=>{
  const bookings = await loadBookings();
  const blob = new Blob([JSON.stringify(bookings, null, 2)], {type:'application/json'});
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'bookings.json';
  document.body.appendChild(a); a.click(); a.remove();
});

// clear all
clearAllBtn.addEventListener('click', ()=>{
  if (!confirm('Clear all bookings?')) return;
  // try backend delete: easiest is to clear local DB fallback
  // for safety, just clear localStorage and inform user that server remains unchanged
  localStorage.removeItem(STORAGE_KEY);
  alert('Local bookings cleared. Server bookings remain; clear server via backend if needed.');
  renderBookings();
});

// clear form
clearFormBtn.addEventListener('click', ()=> {
  scheduleForm.reset();
  delete scheduleForm.dataset.editId;
  formMessage.textContent = '';
});

// init calendar date to today
(function init(){
  const today = new Date().toISOString().slice(0,10);
  calendarDate.value = today;
  dateInput.min = today;
  calendarDate.addEventListener('change', ()=>{ renderBookings(calendarDate.value); });
  renderBookings();
})();

// newsletter & service demo behavior
document.getElementById('newsletterForm').addEventListener('submit', (e)=>{
  e.preventDefault(); alert('Thanks! We will contact you soon.'); e.target.reset();
});
document.querySelectorAll('.book-btn').forEach(b => b.addEventListener('click', ()=> alert('Demo booking: go to Schedule to create interviews.')));

// nav mobile toggle
const menuToggle = document.getElementById('menuToggle');
const mainNav = document.getElementById('mainNav');
menuToggle && menuToggle.addEventListener('click', ()=> mainNav.classList.toggle('open'));

// dark mode toggle (persist)
const darkToggle = document.getElementById('darkToggle');
darkToggle.addEventListener('click', ()=> {
  document.body.classList.toggle('dark');
  localStorage.setItem('theme_dark', document.body.classList.contains('dark') ? '1' : '0');
});
if (localStorage.getItem('theme_dark') === '1') document.body.classList.add('dark');

// nav highlight based on hash
function highlightNav(){ document.querySelectorAll('.nav a').forEach(a=>a.classList.remove('active')); const h=location.hash||'#home'; const act=document.querySelector('.nav a[href="'+h+'"]'); if(act)act.classList.add('active'); }
window.addEventListener('hashchange', highlightNav);
highlightNav();
