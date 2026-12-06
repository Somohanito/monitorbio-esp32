const PdfReport = {
  fmtNum(val, decimals = 0) {
    if (val === null || val === undefined || val === '') return '-';
    const n = Number(val);
    return Number.isFinite(n) ? n.toFixed(decimals) : '-';
  },

  calcBmi(weightKg, heightCm) {
    const w = Number(weightKg);
    const hCm = Number(heightCm);
    if (!Number.isFinite(w) || !Number.isFinite(hCm) || w <= 0 || hCm <= 0) return '-';
    const hM = hCm / 100;
    return (w / (hM * hM)).toFixed(1);
  },

  async generate(patient = {}, history = []) {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF();
    const marginX = 14;
    let y = 18;

    doc.setFontSize(15);
    doc.setTextColor(15, 23, 42);
    doc.text('SEMMCA — Reporte Clínico de Monitoreo Multiparamétrico', marginX, y);
    y += 7;

    doc.setFontSize(9);
    doc.setTextColor(90);
    doc.text(`Generado: ${new Date().toLocaleString()}   |   Almacenamiento: LittleFS (respaldo local)`, marginX, y);
    y += 9;

    doc.setTextColor(15);
    doc.setFontSize(11);
    doc.text('1. Datos del paciente', marginX, y);
    y += 6;

    doc.setFontSize(9.5);
    doc.setTextColor(35);
    const baseHeight = patient.height ?? patient.estatura ?? null;
    const baseWeight = patient.weight ?? null;
    const baseBmi = this.calcBmi(baseWeight, baseHeight);

    const lines = [
      `Nombre: ${patient.nombre || '-'}    ID: ${patient.id || '-'}`,
      `Edad: ${patient.edad || '-'}    Sexo: ${patient.sexo || '-'}    Expediente: ${patient.expediente || '-'}`,
      `Estatura base: ${baseHeight ? baseHeight + ' cm' : '-'}    Peso base: ${baseWeight ? baseWeight + ' kg' : '-'}    IMC base: ${baseBmi}`,
      `Notas clínicas: ${patient.notas || '-'}`
    ];
    for (const line of lines) {
      doc.text(line, marginX, y);
      y += 5.5;
    }

    y += 4;
    doc.setTextColor(15);
    doc.setFontSize(11);
    doc.text('2. Bitácora clínica de mediciones', marginX, y);
    y += 6.5;

    doc.setFontSize(8.5);
    doc.setTextColor(60);
    const headers = ['Toma', 'Hora', 'FC', 'SpO2', 'Temp', 'Peso', 'Estat.', 'IMC', 'Grasa'];
    const colX = [marginX, marginX + 12, marginX + 34, marginX + 50, marginX + 67, marginX + 84, marginX + 102, marginX + 121, marginX + 139];
    headers.forEach((h, i) => doc.text(h, colX[i], y));
    y += 3;
    doc.setDrawColor(180);
    doc.line(marginX, y, 196, y);
    y += 5;

    doc.setTextColor(20);
    const validRows = (Array.isArray(history) ? history : []).filter(r => !Vitals.isRowEmpty(r));
    const rows = [...validRows].reverse().slice(0, 45);
    rows.forEach((r, i) => {
      if (y > 272) {
        doc.addPage();
        y = 18;
      }
      const rowHeight = r.height ?? r.estatura ?? baseHeight;
      const bmi = this.calcBmi(r.weight, rowHeight);
      const tsText = r.hora
        ? r.hora
        : ((r.ts !== undefined && r.ts !== null)
            ? `+${Math.max(0, Math.round(Number(r.ts) / 1000))}s`
            : '-');
      const vals = [
        `#${validRows.length - i}`,
        tsText,
        this.fmtNum(r.hr, 0),
        this.fmtNum(r.spo2, 0),
        this.fmtNum(r.temp, 1),
        this.fmtNum(r.weight, 1),
        this.fmtNum(rowHeight, 1),
        bmi,
        this.fmtNum(r.bodyfat, 1)
      ];
      vals.forEach((v, j) => doc.text(String(v), colX[j], y));
      y += 5.5;
    });

    if (rows.length === 0) {
      doc.setTextColor(110);
      doc.text('Sin mediciones registradas para este paciente.', marginX, y);
      y += 6;
    }

    doc.setFontSize(8);
    doc.setTextColor(110);
    doc.text(
      'Nota técnica: Prototipo SEMMCA. Sensores sujetos a disponibilidad física y calibración; no sustituye valoración médica.',
      marginX,
      288
    );

    const safeName = String(patient.id || 'paciente').replace(/[^A-Za-z0-9_-]/g, '_');
    doc.save(`reporte_SEMMCA_${safeName}.pdf`);
  }
};