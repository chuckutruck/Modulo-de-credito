/* MOTOR FINANCIERO. Importes en centavos enteros. No se calcula mora.
   "simple" (interés simple, tasa plana): interés total = capital × tasa anual × meses / 12.
     Se reparte por igual en el plazo; cada pago cubre interés y capital en la misma proporción.
   "frances" y "aleman" se conservan solo para créditos antiguos: interés diario sobre el capital pendiente. */
const Motor = (() => {
    const c = x => Math.round(Number(x) * 100), u = x => x / 100;
    const dia = s => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d) / 864e5; };
    const sumarMeses = (s, n) => {
        const [y, m, d] = s.split('-').map(Number), t = new Date(Date.UTC(y, m - 1 + n, 1));
        t.setUTCDate(Math.min(d, new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate()));
        return t.toISOString().slice(0, 10);
    };
    const interes = (cap, tasa, dias) => cap * tasa / 100 / 365 * dias;
    const intSimple = k => Math.round(c(k.monto) * (Number(k.tasaAnual) || 0) / 100 * k.plazo / 12);

    function tablaSimple(k) {
        const P = c(k.monto), I = intSimple(k), n = k.plazo, paso = k.frecuencia === 'anual' ? 12 : 1, q = Math.round((P + I) / n), filas = [];
        let cap = P, int = I;
        for (let m = Math.min(paso, n), prev = 0; ; m = Math.min(m + paso, n)) {
            const fin = m === n, a = fin ? cap + int : Math.min(cap + int, q * (m - prev));
            const i = fin ? int : Math.min(int, Math.round(a * I / (P + I))), k2 = Math.min(cap, a - i), i2 = a - k2;
            cap -= k2; int -= i2; prev = m;
            if (a > 0) filas.push({ cuota: filas.length + 1, fecha: sumarMeses(k.fechaDesembolso, m), cuotaTotal: u(a), capital: u(k2), interes: u(i2), saldo: u(cap + int) });
            if (fin) return filas;
        }
    }
    function tabla(k) {
        if (k.sistema === 'simple') return tablaSimple(k);
        const P = c(k.monto), n = k.plazo, tasa = Number(k.tasaAnual) || 0;
        const fechas = Array.from({ length: n }, (_, i) => sumarMeses(k.fechaDesembolso, i + 1));
        const correr = (cuota, out) => {
            let cap = P, prev = dia(k.fechaDesembolso);
            fechas.forEach((fecha, j) => {
                const d = dia(fecha), i = Math.round(interes(cap, tasa, d - prev)); prev = d;
                const a = j === n - 1 && out ? cap : k.sistema === 'aleman' ? Math.min(cap, Math.floor(P / n)) : Math.max(0, Math.min(cap, cuota - i));
                cap -= a;
                if (out && a + i > 0) out.push({ cuota: j + 1, fecha, cuotaTotal: u(a + i), capital: u(a), interes: u(i), saldo: u(cap) });
            });
            return cap;
        };
        const filas = [];
        if (k.sistema === 'aleman') { correr(0, filas); return filas; }
        let lo = Math.floor(P / n), hi = P + Math.ceil(P * tasa / 100 * 2) + 1;
        while (lo < hi) { const m = (lo + hi) >> 1; correr(m) <= 0 ? hi = m : lo = m + 1; }
        correr(lo, filas); return filas;
    }

    // Valor a pagar por mes y por año (primeros 12 meses, o todo el plazo si es menor).
    function valores(k) {
        const T = tabla({ ...k, frecuencia: 'mensual' }), s = (l, f) => u(l.reduce((t, x) => t + c(x[f]), 0));
        return { mensual: T[0].cuotaTotal, anual: s(T.slice(0, 12), 'cuotaTotal'), interesTotal: s(T, 'interes'), total: s(T, 'cuotaTotal') };
    }

    // pagos: [{id, fecha, monto, timestamp}] válidos. Devuelve la situación del crédito en la fecha "al".
    function estado(k, pagos, al) {
        const T = tabla(k), venc = T.map(f => ({ d: dia(f.fecha), a: c(f.cuotaTotal) })), D = dia(al), simple = k.sistema === 'simple';
        const lista = pagos.filter(p => p.fecha <= al).sort((a, b) => a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : (a.timestamp || 0) - (b.timestamp || 0));
        const tol = Math.round(venc[0].a / 100); // menos del 1 % de una cuota no cuenta como pendiente
        const P = c(k.monto), I = simple ? intSimple(k) : 0;
        let cap = P, carry = I, ult = dia(k.fechaDesembolso), pagado = 0, exceso = 0;
        const tot = { interes: 0, capital: 0 }, movs = [];
        const intHasta = d => simple ? carry : carry + interes(cap, Number(k.tasaAnual) || 0, d - ult);
        for (const p of lista) {
            const d = dia(p.fecha); if (d > ult) { carry = intHasta(d); ult = d; }
            const a = c(p.monto), di = Math.round(carry); let pi, pc;
            if (simple) { pi = a >= cap + di ? di : Math.min(di, Math.round(a * I / (P + I))); pc = Math.min(cap, a - pi); pi = Math.min(di, a - pc); }
            else { pi = Math.min(a, di); pc = Math.min(a - pi, cap); }
            carry = pi === di ? 0 : carry - pi; cap -= pc; exceso += a - pi - pc; pagado += pi + pc;
            tot.interes += pi; tot.capital += pc;
            movs.push({ id: p.id, fecha: p.fecha, monto: u(a), interes: u(pi), capital: u(pc), saldo: u(cap + Math.round(carry)) });
        }
        if (D > ult) carry = intHasta(D);
        const i = Math.round(carry), saldo = cap + i;
        let acum = 0, vencido = 0, prox = null;
        for (const v of venc) if (v.d < D) vencido += v.a;
        vencido -= pagado; const fin = D > venc.at(-1).d;
        const pend = saldo <= 0 ? 0 : fin ? saldo : vencido > tol ? Math.min(vencido, saldo) : 0;
        if (saldo > 0) for (const [j, v] of venc.entries()) {
            acum += v.a;
            if (acum > pagado + tol || j === venc.length - 1) { prox = { fecha: T[j].fecha, monto: u(Math.min(Math.max(1, acum - pagado), v.a, saldo)) }; break; }
        }
        return { capital: u(cap), interes: u(i), saldo: u(saldo), pendiente: u(pend), proximo: prox, exceso: u(exceso), pagado: { interes: u(tot.interes), capital: u(tot.capital) }, movs, tabla: T, cancelado: saldo <= 0 };
    }
    return { tabla, valores, estado, sumarMeses };
})();
if (typeof module !== 'undefined') module.exports = Motor;
