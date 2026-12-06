const Vitals = {
  thresholds: {
    hr:   { min: 45, max: 130 },
    spo2: { min: 90, max: 100 },
    temp: { min: 35.0, max: 38.5 }
  },

  latest: {},
  rows: [],

  reset() {
    this.latest = {};
    this.rows = [];
    const ids = ['vHR', 'vSpO2', 'vTemp', 'vWeight', 'vHeight', 'vBMI', 'vFat', 'bpmValue'];
    for (const id of ids) {
      const el = document.getElementById(id);
      if (el) el.textContent = '--';
    }
    const bmiCat = document.getElementById('bmiCategory');
    if (bmiCat) bmiCat.textContent = 'kg/m²';
    document.querySelectorAll('.vital-card.alarm').forEach(c => c.classList.remove('alarm'));
    const banner = document.getElementById('alarmBanner');
    if (banner) banner.classList.remove('show');
    const summary = document.getElementById('historySummary');
    if (summary) summary.textContent = '0 tomas';
  },

  computeBmi(weightKg, heightCm) {
    const w = Number(weightKg);
    const hCm = Number(heightCm);
    if (!Number.isFinite(w) || !Number.isFinite(hCm) || w <= 0 || hCm <= 0) return null;
    const hM = hCm / 100;
    return Number((w / (hM * hM)).toFixed(1));
  },

  bmiLabel(bmi) {
    if (bmi === null || !Number.isFinite(bmi)) return 'kg/m²';
    if (bmi < 18.5) return 'Bajo peso';
    if (bmi < 25.0) return 'Normal';
    if (bmi < 30.0) return 'Sobrepeso';
    return 'Obesidad';
  },

  formatNum(value, decimals = 0) {
    if (value === null || value === undefined || value === '') return '--';
    const num = Number(value);
    if (!Number.isFinite(num)) return '--';
    return num.toFixed(decimals);
  },

  setValue(id, value, unitDecimals = 0) {
    const el = document.getElementById(id);
    if (!el) return;
    el.textContent = this.formatNum(value, unitDecimals);
  },

  clearLiveSensorIfUnstored(param) {
    const hasSavedInRows = this.rows.some(r => r[param] !== undefined && r[param] !== null && r[param] !== '');
    if (!hasSavedInRows) {
      delete this.latest[param];
      if (param === 'spo2') this.setValue('vSpO2', null);
      if (param === 'hr') this.setValue('vHR', null);
      this.checkAlarms();
    }
  },

  applyMeasurement(m, opts = {}) {
    if (!m || typeof m !== 'object') return;
    if (opts.replace) {
      this.latest = { ...m };
    } else {
      this.latest = { ...this.latest, ...m };
    }

    if (m.hr !== undefined && m.hr !== null && m.hr !== '' && Number(m.hr) > 0) {
      this.setValue('vHR', m.hr, 0);
    }
    if (m.spo2 !== undefined && m.spo2 !== null && m.spo2 !== '' && Number(m.spo2) > 0) {
      this.setValue('vSpO2', m.spo2, 0);
    }
    if (m.temp !== undefined && m.temp !== null && m.temp !== '') {
      this.setValue('vTemp', m.temp, 1);
    }
    if (m.weight !== undefined && m.weight !== null && m.weight !== '') {
      this.setValue('vWeight', m.weight, 1);
    }
    const hVal = m.height ?? m.estatura;
    if (hVal !== undefined && hVal !== null && hVal !== '') {
      this.setValue('vHeight', hVal, 1);
    }
    if (m.bodyfat !== undefined && m.bodyfat !== null && m.bodyfat !== '') {
      this.setValue('vFat', m.bodyfat, 1);
    }

    const w = this.latest.weight;
    const h = this.latest.height ?? this.latest.estatura;
    const bmi = this.computeBmi(w, h);
    this.setValue('vBMI', bmi, 1);
    const bmiCat = document.getElementById('bmiCategory');
    if (bmiCat) bmiCat.textContent = this.bmiLabel(bmi);

    this.checkAlarms();
  },

  checkAlarms() {
    const problems = [];
    const check = (key, label, unit, decimals = 0) => {
      const rawVal = this.latest[key];
      const range = this.thresholds[key];
      const card = document.querySelector(`.vital-card[data-param="${key}"]`);
      const numVal = Number(rawVal);

      if (rawVal === undefined || rawVal === null || rawVal === '' || !Number.isFinite(numVal) || numVal <= 0 || !range) {
        if (card) card.classList.remove('alarm');
        return;
      }

      if (key === 'hr' && (numVal < 30 || numVal > 210)) {
        if (card) card.classList.remove('alarm');
        return;
      }

      const out = numVal < range.min || numVal > range.max;
      if (card) card.classList.toggle('alarm', out);
      if (out) {
        problems.push(`${label} fuera de rango: ${numVal.toFixed(decimals)}${unit}`);
      }
    };

    check('hr', 'FC', ' lpm', 0);
    check('spo2', 'SpO₂', '%', 0);
    check('temp', 'Temp', '°C', 1);

    const banner = document.getElementById('alarmBanner');
    if (!banner) return;
    if (problems.length > 0) {
      banner.textContent = '⚠ ' + problems.join('  •  ');
      banner.classList.add('show');
    } else {
      banner.classList.remove('show');
    }
  },

  isRowEmpty(r) {
    if (!r || typeof r !== 'object') return true;
    const keys = ['hr', 'spo2', 'temp', 'weight', 'height', 'estatura', 'bodyfat', 'water', 'muscle', 'bone'];
    return !keys.some(k => r[k] !== undefined && r[k] !== null && r[k] !== '');
  },

  renderHistory(rows, fallbackHeight = null, handlers = {}) {
    this.rows = Array.isArray(rows) ? rows : [];
    const tbody = document.getElementById('historyBody');
    const summary = document.getElementById('historySummary');
    const clearEmptyBtn = document.getElementById('btnClearEmptyRows');
    if (!tbody) return;
    tbody.innerHTML = '';

    const hasEmpty = this.rows.some(r => this.isRowEmpty(r));
    if (clearEmptyBtn) {
      clearEmptyBtn.style.display = hasEmpty ? 'inline-block' : 'none';
    }

    if (summary) summary.textContent = `${this.rows.length} toma(s)`;

    if (this.rows.length === 0) {
      tbody.innerHTML = '<tr><td colspan="10" class="empty-row">Sin tomas guardadas aún. Usa el botón verde "Guardar toma actual" para registrar.</td></tr>';
      return;
    }

    const indexed = this.rows.map((r, idx) => ({ r, idx })).reverse();
    for (const { r, idx } of indexed) {
      const hCm = r.height ?? r.estatura ?? fallbackHeight;
      const bmi = this.computeBmi(r.weight, hCm);
      const timeLabel = r.hora
        ? r.hora
        : ((r.ts !== undefined && r.ts !== null)
            ? '+' + Math.max(0, Math.round(Number(r.ts) / 1000)) + 's'
            : '--');

      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td>#${idx + 1}</td>
        <td>${timeLabel}</td>
        <td>${this.formatNum(r.hr, 0)}</td>
        <td>${this.formatNum(r.spo2, 0)}</td>
        <td>${this.formatNum(r.temp, 1)}</td>
        <td>${this.formatNum(r.weight, 1)}</td>
        <td>${this.formatNum(hCm, 1)}</td>
        <td>${bmi !== null ? bmi.toFixed(1) : '--'}</td>
        <td>${this.formatNum(r.bodyfat, 1)}</td>
        <td>
          <div class="row-actions">
            <button type="button" class="mini-btn edit">Editar</button>
            <button type="button" class="mini-btn del">Borrar</button>
          </div>
        </td>`;

      tr.querySelector('.mini-btn.edit')?.addEventListener('click', () => {
        if (handlers.onEdit) handlers.onEdit(idx, r);
      });
      tr.querySelector('.mini-btn.del')?.addEventListener('click', () => {
        if (handlers.onDelete) handlers.onDelete(idx, r);
      });

      tbody.appendChild(tr);
    }
  }
};