(function () {
  const chart = new EcgChart(document.getElementById('ecgCanvas'));
  let ws = null;
  let reconnectTimer = null;
  let undoStack = [];
  let toastTimer = null;

  function nowClockStr() {
    const d = new Date();
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    const ss = String(d.getSeconds()).padStart(2, '0');
    return `${hh}:${mm}:${ss}`;
  }

  function showToast(msg) {
    const el = document.getElementById('toastBanner');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2800);
  }

  function pushUndo(action) {
    undoStack.push(action);
    if (undoStack.length > 15) undoStack.shift();
    syncUndoButton();
  }

  function syncUndoButton() {
    const btn = document.getElementById('btnUndo');
    if (btn) btn.disabled = undoStack.length === 0;
  }

  function updateSensorNote(text) {
    const el = document.getElementById('sensorStateNote');
    if (el) el.textContent = text;
  }

  function initialsFromName(name) {
    const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return '--';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }

  function updateLiveBmiPreview() {
    const previewEl = document.getElementById('liveBmiPreview');
    if (!previewEl) return;
    const w = document.getElementById('qWeight').value || Vitals.latest.weight;
    const h = document.getElementById('qHeight').value || Vitals.latest.height || Vitals.latest.estatura;
    const bmi = Vitals.computeBmi(w, h);
    if (bmi !== null) {
      previewEl.textContent = `IMC calculado: ${bmi.toFixed(1)} kg/m² (${Vitals.bmiLabel(bmi)})`;
    } else {
      previewEl.textContent = 'IMC calculado: ingresa peso y estatura';
    }
  }

  function renderPatientHeader(patient) {
    const banner = document.getElementById('patientBanner');
    const avatar = document.getElementById('patientAvatar');
    const idBadge = document.getElementById('patientIdBadge');
    const nameEl = document.getElementById('psName');
    const metaRow = document.getElementById('patientMetaRow');
    const notesRow = document.getElementById('patientNotesRow');
    const editBtn = document.getElementById('btnEditPatient');

    if (!patient || !patient.id) {
      banner.classList.add('no-patient');
      avatar.textContent = '--';
      idBadge.textContent = 'SIN PACIENTE';
      nameEl.textContent = 'Ningún paciente activo';
      metaRow.innerHTML = '<span>Selecciona un paciente registrado o crea un expediente nuevo para guardar mediciones.</span>';
      notesRow.style.display = 'none';
      editBtn.disabled = true;
      return;
    }

    banner.classList.remove('no-patient');
    avatar.textContent = initialsFromName(patient.nombre);
    idBadge.textContent = patient.id;
    nameEl.textContent = patient.nombre || 'Paciente sin nombre';
    editBtn.disabled = false;

    const metaBits = [];
    if (patient.edad) metaBits.push(`Edad: <strong>${patient.edad} años</strong>`);
    if (patient.sexo) metaBits.push(`Sexo: <strong>${patient.sexo}</strong>`);
    if (patient.expediente) metaBits.push(`Expediente: <strong>${patient.expediente}</strong>`);
    const h = patient.height ?? patient.estatura;
    if (h) metaBits.push(`Estatura: <strong>${h} cm</strong>`);
    if (patient.weight) metaBits.push(`Peso base: <strong>${patient.weight} kg</strong>`);
    metaRow.innerHTML = metaBits.length > 0
      ? metaBits.map(b => `<span>${b}</span>`).join('')
      : '<span>Expediente activo · listo para capturar mediciones</span>';

    if (patient.notas) {
      notesRow.textContent = `Notas clínicas: ${patient.notas}`;
      notesRow.style.display = 'block';
    } else {
      notesRow.style.display = 'none';
    }

    const qHeight = document.getElementById('qHeight');
    if (qHeight && h) {
      qHeight.value = h;
    }
    updateLiveBmiPreview();
  }

  async function refreshPatientCount() {
    const list = await Patients.list();
    const pill = document.getElementById('patientCountPill');
    if (pill) pill.textContent = String(list.length);

    const unnamedBtn = document.getElementById('btnCleanUnnamed');
    if (unnamedBtn) {
      const hasUnnamed = list.some(p => !p.nombre || p.nombre.trim().toLowerCase() === 'sin nombre');
      unnamedBtn.style.display = hasUnnamed ? 'inline-block' : 'none';
    }
    return list;
  }

  function connectWs() {
    const host = location.host || 'monitor.local';
    ws = new WebSocket(`ws://${host}/ws`);

    ws.onopen = () => {
      document.getElementById('linkDot').classList.add('online');
      document.getElementById('connLabel').textContent = 'En línea';
      clearTimeout(reconnectTimer);
    };
    ws.onclose = () => {
      document.getElementById('linkDot').classList.remove('online');
      document.getElementById('connLabel').textContent = 'Reconectando…';
      reconnectTimer = setTimeout(connectWs, 2000);
    };
    ws.onerror = () => ws.close();

    ws.onmessage = (evt) => {
      let msg;
      try { msg = JSON.parse(evt.data); } catch { return; }

      if (msg.type === 'ecg') {
        chart.pushSamples(msg.samples);
        const leadTag = document.getElementById('leadStatus');
        const bpmEl = document.getElementById('bpmValue');

        if (msg.leadsOff) {
          leadTag.textContent = 'electrodos desconectados';
          leadTag.classList.add('off');
          bpmEl.textContent = '--';
        } else {
          leadTag.textContent = 'electrodos conectados';
          leadTag.classList.remove('off');
          if (msg.bpm >= 35 && msg.bpm <= 200) {
            bpmEl.textContent = msg.bpm;
            Vitals.applyMeasurement({ hr: msg.bpm });
          } else {
            bpmEl.textContent = '--';
          }
        }
      }

      if (msg.type === 'vitals') {
        const srcSpO2 = document.getElementById('srcSpO2');
        const srcHR = document.getElementById('srcHR');

        if (!msg.fingerDetected) {
          srcSpO2.textContent = 'Sin dedo';
          srcSpO2.classList.add('manual');
          Vitals.clearLiveSensorIfUnstored('spo2');
          updateSensorNote('MAX30102: esperando dedo · ECG: canal analógico');
          return;
        }

        if (msg.validReading) {
          const patch = { spo2: msg.spo2 };
          if (msg.bpm >= 35 && msg.bpm <= 200) {
            patch.hr = msg.bpm;
            srcHR.textContent = 'MAX30102';
            srcHR.classList.remove('manual');
          }
          Vitals.applyMeasurement(patch);
          srcSpO2.textContent = 'MAX30102';
          srcSpO2.classList.remove('manual');
          const bpmStr = (msg.bpm >= 35 && msg.bpm <= 200) ? ` · FC ${Math.round(msg.bpm)} lpm` : '';
          updateSensorNote(`MAX30102 activo: SpO₂ ${Math.round(msg.spo2)}%${bpmStr}`);
        } else {
          srcSpO2.textContent = 'Leyendo…';
          srcSpO2.classList.add('manual');
          updateSensorNote('MAX30102: dedo detectado, estabilizando pulso…');
        }
      }
    };
  }

  function renderLoop() {
    chart.render();
    requestAnimationFrame(renderLoop);
  }

  async function refreshStatus() {
    try {
      const res = await fetch('/api/status');
      const s = await res.json();
      document.getElementById('netMode').textContent =
        (s.mode === 'station' ? 'WIFI · ' : 'AP · ') + s.ip;
      document.getElementById('statusInfo').textContent =
        `Modo: ${s.mode === 'station' ? 'red WiFi' : 'punto de acceso'} · IP: ${s.ip} · ` +
        `Memoria: ${s.sdReady ? 'LittleFS/SD activa' : 'sin almacenamiento'}`;
    } catch {}
  }

  function syncModalBodyClass() {
    const anyOpen = document.querySelectorAll('.modal.open').length > 0;
    document.body.classList.toggle('modal-open', anyOpen);
  }

  function openModal(id) {
    document.getElementById(id).classList.add('open');
    syncModalBodyClass();
  }

  function closeModal(id) {
    document.getElementById(id).classList.remove('open');
    syncModalBodyClass();
  }

  document.querySelectorAll('[data-close]').forEach(btn =>
    btn.addEventListener('click', (e) => closeModal(e.target.closest('.modal').id))
  );
  document.querySelectorAll('.modal').forEach(m =>
    m.addEventListener('click', (e) => { if (e.target === m) closeModal(m.id); })
  );

  function openManualModalForEdit(index = null, row = null, focusField = null) {
    if (!Patients.current || !Patients.current.id) {
      alert('Selecciona o registra un paciente primero');
      openModal('modalPatientForm');
      return;
    }
    const form = document.getElementById('formManual');
    form.reset();
    document.getElementById('editRowIndex').value = index !== null ? String(index) : '';
    document.getElementById('manualModalTitle').textContent =
      index !== null ? `Editar toma #${index + 1}` : 'Captura completa de parámetros';

    const sourceData = row || {};
    const fields = ['hr', 'spo2', 'temp', 'weight', 'height', 'bodyfat', 'water', 'muscle', 'bone'];
    for (const f of fields) {
      const input = form.elements[f];
      if (input && sourceData[f] !== undefined && sourceData[f] !== null && sourceData[f] !== '') {
        input.value = sourceData[f];
      }
    }
    if (index === null) {
      const qT = document.getElementById('qTemp').value;
      const qW = document.getElementById('qWeight').value;
      const qH = document.getElementById('qHeight').value;
      if (qT && !form.elements.temp.value) form.elements.temp.value = qT;
      if (qW && !form.elements.weight.value) form.elements.weight.value = qW;
      if (qH && !form.elements.height.value) form.elements.height.value = qH;
      const baseH = Patients.current.height ?? Patients.current.estatura;
      if (baseH && !form.elements.height.value) form.elements.height.value = baseH;
    }

    openModal('modalManual');
    if (focusField && form.elements[focusField]) {
      setTimeout(() => form.elements[focusField].focus(), 50);
    }
  }

  async function reloadPatientHistory(patient) {
    const history = await Patients.history(patient.id);
    const baseHeight = patient.height ?? patient.estatura ?? null;
    const baseWeight = patient.weight ?? null;

    Vitals.reset();
    if (baseWeight || baseHeight) {
      Vitals.applyMeasurement({ weight: baseWeight, height: baseHeight }, { replace: true });
    }
    for (const row of history) {
      Vitals.applyMeasurement(row);
    }
    updateLiveBmiPreview();

    Vitals.renderHistory(history, baseHeight, {
      onEdit: (idx, row) => openManualModalForEdit(idx, row),
      onDelete: async (idx) => {
        const currentRows = [...Vitals.rows];
        const previousRows = currentRows.map(r => ({ ...r }));
        const nextRows = currentRows.filter((_, i) => i !== idx);
        try {
          const newId = await Patients.replaceHistory(patient.id, nextRows);
          pushUndo({ type: 'history', patientId: newId, rows: previousRows });
          await selectPatient(newId, false);
          showToast('Toma eliminada (puedes deshacer)');
        } catch (err) {
          alert('Error al borrar toma: ' + err.message);
        }
      }
    });
  }

  document.getElementById('btnClearEmptyRows')?.addEventListener('click', async () => {
    if (!Patients.current || !Patients.current.id) return;
    const prevRows = Vitals.rows.map(r => ({ ...r }));
    const cleanRows = prevRows.filter(r => !Vitals.isRowEmpty(r));
    try {
      const newId = await Patients.replaceHistory(Patients.current.id, cleanRows);
      pushUndo({ type: 'history', patientId: newId, rows: prevRows });
      await selectPatient(newId, false);
      showToast('Filas vacías eliminadas');
    } catch (err) {
      alert('Error al limpiar filas: ' + err.message);
    }
  });

  async function refreshDirectoryList(filterText = '') {
    await Patients.renderList(
      document.getElementById('patientList'),
      {
        onSelect: (id) => selectPatient(id, true),
        onEdit: async (id) => {
          await selectPatient(id, true);
          openEditPatientModal();
        },
        onDelete: async (id) => {
          if (!confirm(`¿Eliminar paciente ${id}?`)) return;
          await deletePatientById(id);
          await refreshDirectoryList(document.getElementById('patientSearch')?.value || '');
        }
      },
      filterText
    );
  }

  async function selectPatient(id, shouldCloseModal = true) {
    const patient = await Patients.select(id, async (p) => {
      renderPatientHeader(p);
      if (shouldCloseModal) closeModal('modalPatients');
      await reloadPatientHistory(p);
    });
    await refreshPatientCount();
    return patient;
  }

  function openNewPatientModal() {
    closeModal('modalPatients');
    document.getElementById('formPatient').reset();
    document.getElementById('pfId').value = '';
    document.getElementById('patientFormTitle').textContent = 'Registrar nuevo paciente';
    document.getElementById('btnSavePatient').textContent = 'Crear expediente';
    document.getElementById('btnDeletePatient').style.display = 'none';
    openModal('modalPatientForm');
  }

  function openEditPatientModal() {
    if (!Patients.current || !Patients.current.id) return;
    const p = Patients.current;
    document.getElementById('pfId').value = p.id;
    document.getElementById('pfNombre').value = p.nombre || '';
    document.getElementById('pfEdad').value = p.edad ?? '';
    document.getElementById('pfSexo').value = p.sexo || '';
    document.getElementById('pfExpediente').value = p.expediente || '';
    document.getElementById('pfHeight').value = p.height ?? p.estatura ?? '';
    document.getElementById('pfWeight').value = p.weight ?? '';
    document.getElementById('pfTemp').value = '';
    document.getElementById('pfNotas').value = p.notas || '';
    document.getElementById('patientFormTitle').textContent = `Editar paciente (${p.id})`;
    document.getElementById('btnSavePatient').textContent = 'Guardar cambios';
    document.getElementById('btnDeletePatient').style.display = 'inline-block';
    openModal('modalPatientForm');
  }

  async function deletePatientById(id) {
    if (!id) return;
    try {
      const fullPatient = await Patients.get(id);
      const histRows = await Patients.history(id);
      await Patients.remove(id);
      pushUndo({ type: 'patient_delete', patient: fullPatient, history: histRows });

      const remaining = await refreshPatientCount();
      if (Patients.current && Patients.current.id === id) {
        if (remaining.length > 0) {
          await selectPatient(remaining[0].id, false);
        } else {
          Patients.current = null;
          renderPatientHeader(null);
          Vitals.reset();
          document.getElementById('historyBody').innerHTML =
            '<tr><td colspan="10" class="empty-row">Selecciona o registra un paciente para guardar tomas clínicas</td></tr>';
        }
      }
      showToast(`Paciente ${id} eliminado`);
    } catch (err) {
      alert('Error al eliminar paciente: ' + err.message);
    }
  }

  document.getElementById('btnSelectPatient').addEventListener('click', async () => {
    const searchEl = document.getElementById('patientSearch');
    if (searchEl) searchEl.value = '';
    await refreshPatientCount();
    await refreshDirectoryList('');
    openModal('modalPatients');
  });

  document.getElementById('patientSearch')?.addEventListener('input', async (e) => {
    await refreshDirectoryList(e.target.value);
  });

  document.getElementById('btnCleanUnnamed')?.addEventListener('click', async () => {
    const list = await Patients.list();
    const unnamed = list.filter(p => !p.nombre || p.nombre.trim().toLowerCase() === 'sin nombre');
    if (unnamed.length === 0) return;
    if (!confirm(`¿Eliminar ${unnamed.length} registro(s) "Sin nombre"?`)) return;
    for (const p of unnamed) {
      await Patients.remove(p.id);
    }
    const remaining = await refreshPatientCount();
    await refreshDirectoryList('');
    if (Patients.current && unnamed.some(u => u.id === Patients.current.id)) {
      if (remaining.length > 0) {
        await selectPatient(remaining[0].id, false);
      } else {
        Patients.current = null;
        renderPatientHeader(null);
        Vitals.reset();
      }
    }
    showToast(`${unnamed.length} registro(s) "Sin nombre" eliminados`);
  });

  document.getElementById('btnNewPatient').addEventListener('click', openNewPatientModal);
  document.getElementById('btnNewFromDir').addEventListener('click', openNewPatientModal);
  document.getElementById('btnEditPatient').addEventListener('click', openEditPatientModal);

  document.getElementById('formPatient').addEventListener('submit', async (e) => {
    e.preventDefault();
    const existingId = document.getElementById('pfId').value.trim();
    const nombreVal = document.getElementById('pfNombre').value.trim();
    if (!nombreVal) {
      alert('Escribe el nombre completo del paciente');
      return;
    }

    const weightVal = document.getElementById('pfWeight').value ? Number(document.getElementById('pfWeight').value) : '';
    const heightVal = document.getElementById('pfHeight').value ? Number(document.getElementById('pfHeight').value) : '';
    const tempVal   = document.getElementById('pfTemp').value   ? Number(document.getElementById('pfTemp').value)   : '';

    const payload = {
      nombre: nombreVal,
      edad: document.getElementById('pfEdad').value ? Number(document.getElementById('pfEdad').value) : '',
      sexo: document.getElementById('pfSexo').value,
      expediente: document.getElementById('pfExpediente').value.trim(),
      height: heightVal,
      weight: weightVal,
      notas: document.getElementById('pfNotas').value.trim()
    };

    try {
      if (existingId) {
        const prevSnapshot = { ...(Patients.current || {}) };
        await Patients.update(existingId, payload);
        if (weightVal !== '' || heightVal !== '' || tempVal !== '') {
          const initialMeas = { hora: nowClockStr() };
          if (weightVal !== '') initialMeas.weight = weightVal;
          if (heightVal !== '') initialMeas.height = heightVal;
          if (tempVal !== '') initialMeas.temp = tempVal;
          await Patients.addMeasurement(existingId, initialMeas);
        }
        pushUndo({ type: 'patient_edit', patient: prevSnapshot });
        closeModal('modalPatientForm');
        await selectPatient(existingId, false);
        showToast('Paciente actualizado');
      } else {
        const { id } = await Patients.create(payload);
        if (weightVal !== '' || heightVal !== '' || tempVal !== '') {
          const initialMeas = { hora: nowClockStr() };
          if (weightVal !== '') initialMeas.weight = weightVal;
          if (heightVal !== '') initialMeas.height = heightVal;
          if (tempVal !== '') initialMeas.temp = tempVal;
          await Patients.addMeasurement(id, initialMeas);
        }
        pushUndo({ type: 'patient_create', patientId: id });
        closeModal('modalPatientForm');
        await selectPatient(id, false);
        showToast(`Paciente ${nombreVal} (${id}) registrado`);
      }
    } catch (err) {
      alert('Error al guardar paciente: ' + err.message);
    }
  });

  document.getElementById('btnDeletePatient').addEventListener('click', async () => {
    const id = document.getElementById('pfId').value.trim();
    if (!id) return;
    if (!confirm(`¿Eliminar al paciente ${id}? Podrás recuperarlo con "Deshacer".`)) return;
    closeModal('modalPatientForm');
    await deletePatientById(id);
  });

  document.getElementById('btnUndo').addEventListener('click', async () => {
    const last = undoStack.pop();
    syncUndoButton();
    if (!last) return;

    try {
      if (last.type === 'patient_edit' && last.patient && last.patient.id) {
        await Patients.update(last.patient.id, last.patient);
        await selectPatient(last.patient.id, false);
        showToast('Edición revertida');
      } else if (last.type === 'patient_create' && last.patientId) {
        await Patients.remove(last.patientId);
        const remaining = await refreshPatientCount();
        if (remaining.length > 0) {
          await selectPatient(remaining[0].id, false);
        } else {
          Patients.current = null;
          renderPatientHeader(null);
          Vitals.reset();
        }
        showToast('Registro deshecho');
      } else if (last.type === 'patient_delete' && last.patient) {
        const { id: _oldId, fechaAlta: _fa, ...clean } = last.patient;
        const created = await Patients.create(clean);
        for (const r of (last.history || [])) {
          const { ts: _ts, ...mPayload } = r;
          await Patients.addMeasurement(created.id, mPayload);
        }
        await selectPatient(created.id, false);
        showToast(`Paciente restaurado (${created.id})`);
      } else if (last.type === 'history' && last.patientId) {
        const restoredId = await Patients.replaceHistory(last.patientId, last.rows || []);
        await selectPatient(restoredId, false);
        showToast('Historial restaurado');
      }
    } catch (err) {
      alert('No se pudo deshacer: ' + err.message);
    }
  });

  ['qTemp', 'qWeight', 'qHeight'].forEach(id => {
    document.getElementById(id)?.addEventListener('input', updateLiveBmiPreview);
  });

  document.getElementById('formQuickManual').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!Patients.current || !Patients.current.id) {
      alert('Selecciona o crea un paciente primero para guardar su toma.');
      openNewPatientModal();
      return;
    }

    const tRaw = document.getElementById('qTemp').value;
    const wRaw = document.getElementById('qWeight').value;
    const hRaw = document.getElementById('qHeight').value;

    const measurement = { hora: nowClockStr() };
    if (tRaw !== '' && Number.isFinite(Number(tRaw))) measurement.temp = Number(tRaw);
    if (wRaw !== '' && Number.isFinite(Number(wRaw))) measurement.weight = Number(wRaw);
    if (hRaw !== '' && Number.isFinite(Number(hRaw))) measurement.height = Number(hRaw);

    if (Vitals.latest.hr && Number(Vitals.latest.hr) > 0) measurement.hr = Math.round(Number(Vitals.latest.hr));
    if (Vitals.latest.spo2 && Number(Vitals.latest.spo2) > 0) measurement.spo2 = Math.round(Number(Vitals.latest.spo2));

    const paramKeys = Object.keys(measurement).filter(k => k !== 'hora');
    if (paramKeys.length === 0) {
      alert('Ingresa Temperatura, Peso o coloca el dedo en el sensor antes de guardar la toma.');
      document.getElementById('qTemp').focus();
      return;
    }

    try {
      const prevRows = Vitals.rows.map(r => ({ ...r }));
      await Patients.addMeasurement(Patients.current.id, measurement);

      // Si se ingresó peso o estatura nuevos, actualizar también el expediente base del paciente
      if (measurement.weight !== undefined || measurement.height !== undefined) {
        const updatedProfile = {
          ...Patients.current,
          weight: measurement.weight !== undefined ? measurement.weight : Patients.current.weight,
          height: measurement.height !== undefined ? measurement.height : (Patients.current.height ?? Patients.current.estatura)
        };
        await Patients.update(Patients.current.id, updatedProfile);
      }

      pushUndo({ type: 'history', patientId: Patients.current.id, rows: prevRows });
      document.getElementById('qTemp').value = '';
      document.getElementById('qWeight').value = '';
      await selectPatient(Patients.current.id, false);
      showToast(`Toma guardada en ${Patients.current.nombre}`);
    } catch (err) {
      alert('Error al guardar toma: ' + err.message);
    }
  });

  document.querySelectorAll('.vital-card.clickable').forEach(card => {
    card.addEventListener('click', () => {
      const param = card.getAttribute('data-param');
      if (param === 'temp') { document.getElementById('qTemp')?.focus(); return; }
      if (param === 'weight') { document.getElementById('qWeight')?.focus(); return; }
      if (param === 'height') { document.getElementById('qHeight')?.focus(); return; }
      openManualModalForEdit(null, null, param);
    });
  });

  document.getElementById('btnManualEntry').addEventListener('click', () => {
    openManualModalForEdit(null, null, 'temp');
  });

  document.getElementById('btnFillCurrentVitals').addEventListener('click', () => {
    const form = document.getElementById('formManual');
    const l = Vitals.latest || {};
    const qT = document.getElementById('qTemp').value;
    const qW = document.getElementById('qWeight').value;
    const qH = document.getElementById('qHeight').value;

    if (l.hr) form.elements.hr.value = Math.round(Number(l.hr));
    if (l.spo2) form.elements.spo2.value = Math.round(Number(l.spo2));
    if (qT || l.temp) form.elements.temp.value = Number(qT || l.temp).toFixed(1);
    if (qW || l.weight) form.elements.weight.value = Number(qW || l.weight).toFixed(1);
    if (qH || l.height || l.estatura) form.elements.height.value = Number(qH || l.height || l.estatura).toFixed(1);
    if (l.bodyfat) form.elements.bodyfat.value = Number(l.bodyfat).toFixed(1);
  });

  document.getElementById('formManual').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!Patients.current || !Patients.current.id) {
      alert('Selecciona o registra un paciente primero');
      return;
    }

    const form = e.target;
    const editIdxStr = document.getElementById('editRowIndex').value;
    const measurement = { hora: nowClockStr() };
    for (const [k, v] of new FormData(form).entries()) {
      if (v !== '' && Number.isFinite(Number(v))) {
        measurement[k] = Number(v);
      }
    }

    const paramKeys = Object.keys(measurement).filter(k => k !== 'hora');
    if (paramKeys.length === 0) {
      alert('Captura al menos un parámetro antes de guardar.');
      return;
    }

    try {
      if (editIdxStr !== '') {
        const idx = Number(editIdxStr);
        const prevRows = Vitals.rows.map(r => ({ ...r }));
        const nextRows = Vitals.rows.map((r, i) =>
          i === idx ? { ...r, ...measurement, hora: r.hora || measurement.hora } : r
        );
        const newId = await Patients.replaceHistory(Patients.current.id, nextRows);
        pushUndo({ type: 'history', patientId: newId, rows: prevRows });
        await selectPatient(newId, false);
        showToast('Toma actualizada');
      } else {
        const prevRows = Vitals.rows.map(r => ({ ...r }));
        await Patients.addMeasurement(Patients.current.id, measurement);
        pushUndo({ type: 'history', patientId: Patients.current.id, rows: prevRows });
        await reloadPatientHistory(Patients.current);
        showToast('Toma guardada en historial');
      }
      closeModal('modalManual');
      form.reset();
    } catch (err) {
      alert('Error al guardar medición: ' + err.message);
    }
  });

  document.getElementById('btnSettings').addEventListener('click', () => {
    refreshStatus();
    openModal('modalSettings');
  });

  document.getElementById('formWifi').addEventListener('submit', async (e) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.target).entries());
    const res = await fetch('/api/wifi', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    });
    const out = await res.json();
    document.getElementById('statusInfo').textContent = out.note || 'Guardado';
  });

  document.getElementById('btnReport').addEventListener('click', async () => {
    if (!Patients.current || !Patients.current.id) {
      alert('Selecciona o registra un paciente antes de generar el PDF');
      return;
    }
    const history = await Patients.history(Patients.current.id);
    await PdfReport.generate(Patients.current, history);
  });

  async function init() {
    connectWs();
    renderLoop();
    refreshStatus();
    syncUndoButton();
    setInterval(refreshStatus, 15000);

    const list = await refreshPatientCount();
    const named = list.filter(p => p.nombre && p.nombre.trim().toLowerCase() !== 'sin nombre');
    if (named.length > 0) {
      await selectPatient(named[0].id, false);
    } else if (list.length > 0) {
      await selectPatient(list[0].id, false);
    } else {
      renderPatientHeader(null);
    }
  }

  init();
})();