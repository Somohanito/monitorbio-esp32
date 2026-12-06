const Patients = {
  current: null,
  cache: [],

  async list() {
    const res = await fetch('/api/patients');
    if (!res.ok) return this.cache;
    const data = await res.json();
    this.cache = Array.isArray(data) ? data : [];
    return this.cache;
  },

  async get(id) {
    if (!id) return null;
    const fromCache = this.cache.find(p => p.id === id) || {};
    const res = await fetch(`/api/patients/${encodeURIComponent(id)}`);
    if (!res.ok) {
      return fromCache.id ? { ...fromCache } : null;
    }
    const detail = await res.json();
    const merged = { ...fromCache, ...(detail && typeof detail === 'object' ? detail : {}), id };
    if (!merged.nombre) merged.nombre = fromCache.nombre || 'Paciente';
    return merged;
  },

  async create(data) {
    const res = await fetch('/api/patients', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    });
    if (!res.ok) {
      let msg = 'No se pudo registrar el paciente';
      try {
        const err = await res.json();
        if (err && err.error) msg = err.error;
      } catch {}
      throw new Error(msg);
    }
    const created = await res.json();
    await this.list();
    return created;
  },

  async update(id, data) {
    if (!id) throw new Error('ID de paciente requerido');
    const res = await fetch(`/api/patients/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...data, id })
    });
    if (!res.ok) {
      let msg = 'No se pudo actualizar el paciente';
      try {
        const err = await res.json();
        if (err && err.error) msg = err.error;
      } catch {}
      throw new Error(msg);
    }
    await this.list();
    return res.json();
  },

  async remove(id) {
    if (!id) throw new Error('ID de paciente requerido');
    const res = await fetch(`/api/patients/${encodeURIComponent(id)}`, {
      method: 'DELETE'
    });
    if (!res.ok) {
      throw new Error('No se pudo eliminar el paciente');
    }
    await this.list();
    return res.json();
  },

  async history(id) {
    if (!id) return [];
    const res = await fetch(`/api/patients/${encodeURIComponent(id)}/history`);
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data) ? data : [];
  },

  async addMeasurement(id, measurement) {
    if (!id || id === 'undefined') {
      throw new Error('Selecciona un paciente válido antes de guardar');
    }
    const res = await fetch(`/api/patients/${encodeURIComponent(id)}/history`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(measurement)
    });
    if (!res.ok) {
      let msg = 'No se pudo guardar la medición';
      try {
        const err = await res.json();
        if (err && err.error) msg = err.error;
      } catch {}
      throw new Error(msg);
    }
    return res.json();
  },

  async replaceHistory(id, rows) {
    const patientSnapshot = await this.get(id);
    if (!patientSnapshot) throw new Error('Paciente no encontrado para actualizar historial');

    const { id: _ignoreId, fechaAlta: _fa, ...cleanPatient } = patientSnapshot;
    await this.remove(id);
    const created = await this.create(cleanPatient);
    const newId = created.id;

    for (const row of rows) {
      const { ts: _ts, ...payload } = row;
      await this.addMeasurement(newId, payload);
    }
    return newId;
  },

  async renderList(ulEl, handlers = {}, filterText = '') {
    const items = await this.list();
    const q = (filterText || '').trim().toLowerCase();
    const filtered = q
      ? items.filter(p =>
          String(p.nombre || '').toLowerCase().includes(q) ||
          String(p.id || '').toLowerCase().includes(q) ||
          String(p.expediente || '').toLowerCase().includes(q)
        )
      : items;

    ulEl.innerHTML = '';
    if (filtered.length === 0) {
      ulEl.innerHTML = '<li class="plist-meta">No hay pacientes registrados.</li>';
      return;
    }
    for (const p of filtered) {
      const li = document.createElement('li');
      if (this.current && this.current.id === p.id) li.classList.add('active-item');
      const expStr = p.expediente ? ` · Exp: ${p.expediente}` : '';

      li.innerHTML = `
        <div class="plist-info">
          <strong>${p.nombre || 'Sin nombre'}</strong>
          <span class="plist-meta">${p.id || ''}${expStr}</span>
        </div>
        <div class="plist-actions">
          <button type="button" class="mini-btn sel">Abrir</button>
          <button type="button" class="mini-btn edit">Editar</button>
          <button type="button" class="mini-btn del">Eliminar</button>
        </div>`;

      li.querySelector('.plist-info').addEventListener('click', () => handlers.onSelect && handlers.onSelect(p.id));
      li.querySelector('.mini-btn.sel').addEventListener('click', () => handlers.onSelect && handlers.onSelect(p.id));
      li.querySelector('.mini-btn.edit').addEventListener('click', () => handlers.onEdit && handlers.onEdit(p.id));
      li.querySelector('.mini-btn.del').addEventListener('click', () => handlers.onDelete && handlers.onDelete(p.id));

      ulEl.appendChild(li);
    }
  },

  async select(id, onReady) {
    const patient = await this.get(id);
    if (!patient || !patient.id) return null;
    this.current = patient;
    if (onReady) await onReady(patient);
    return patient;
  }
};