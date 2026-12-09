import { useCallback, useEffect, useMemo, useState } from 'react'
import { motion } from 'framer-motion'
import { llamar, formatoNumero, leerConfig } from './supabase.js'
import Acceso from './Acceso.jsx'
import Nomina from './Nomina.jsx'
import Configuracion from './Configuracion.jsx'

const ACTUALIZAR_CADA = 20000 // ms

export default function Panel() {
  return (
    <Acceso tipo="panel" titulo="PANEL" subtitulo="CONTROL DE ASISTENCIA">
      {({ clave, salir }) => <Tablero clave={clave} salir={salir} />}
    </Acceso>
  )
}

const hora = (iso) => (iso ? new Date(iso).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }) : '')
const fechaHora = (iso) => (iso ? new Date(iso).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' }) : '')
const pct = (a, b) => (b ? Math.round((a / b) * 100) + '%' : '–')
const sinTildes = (s) => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

// Orden natural de locales: Local 1, Local 2 … Local 10, después las áreas
function ordenArea(a, b) {
  const na = /^Local (\d+)$/.exec(a)
  const nb = /^Local (\d+)$/.exec(b)
  if (na && nb) return +na[1] - +nb[1]
  if (na) return -1
  if (nb) return 1
  return a.localeCompare(b, 'es')
}

function clasificar(rows) {
  return rows.map((r) => ({
    ...r,
    area: r.area || 'Sin área',
    confirmo: !!r.asiste && r.origen !== 'recepcion',
    llego: !!r.llegada,
    dijoNo: r.respondio && r.asiste === false,
    sinResponder: !r.respondio,
    enRecepcion: r.origen === 'recepcion',
  }))
}

function Tablero({ clave, salir }) {
  const [datos, setDatos] = useState(null)
  const [actualizado, setActualizado] = useState(null)
  const [error, setError] = useState('')
  const [vista, setVista] = useState('inscriptos')
  const [filtroLocal, setFiltroLocal] = useState('')
  const [filtroResp, setFiltroResp] = useState('')
  const [buscar, setBuscar] = useState('')
  const [bajando, setBajando] = useState(false)
  const [verLocales, setVerLocales] = useState(false)
  const [cfg, setCfg] = useState(null)
  const sorteoOn = cfg?.sorteo_activo !== 'no'
  const asistOn = cfg?.asistencia_activa !== 'no'

  const leerCfg = useCallback(() => leerConfig().then(setCfg), [])
  useEffect(() => {
    leerCfg()
  }, [leerCfg])

  // Si se apaga una función, vuelve a la lista de inscriptos
  useEffect(() => {
    if ((!asistOn && ['asistieron', 'noAsistieron'].includes(vista)) || (!sorteoOn && ['ganadores', 'excluidos'].includes(vista))) {
      setVista('inscriptos')
    }
    if (!asistOn && ['llego', 'nollego'].includes(filtroResp)) setFiltroResp('')
  }, [asistOn, sorteoOn, vista, filtroResp])

  const cargar = useCallback(async () => {
    try {
      const r = await llamar('panel_datos', { p_clave: clave }, 2)
      setDatos(clasificar(r))
      setActualizado(new Date())
      setError('')
    } catch (e) {
      if (/clave incorrecta/i.test(e?.message || '')) salir()
      else setError('Sin conexión. Se muestran los últimos datos.')
    }
  }, [clave, salir])

  useEffect(() => {
    cargar()
    const t = setInterval(cargar, ACTUALIZAR_CADA)
    return () => clearInterval(t)
  }, [cargar])

  const t = useMemo(() => {
    if (!datos) return null
    const c = (f) => datos.filter(f).length
    return {
      empleados: datos.length,
      confirmaron: c((r) => r.confirmo),
      asistieron: c((r) => r.llego),
      asistieronConfirmados: c((r) => r.llego && r.confirmo),
      noAsistieron: c((r) => r.confirmo && !r.llego),
      enRecepcion: c((r) => r.enRecepcion),
      dijeronNo: c((r) => r.dijoNo),
      sinResponder: c((r) => r.sinResponder),
      excluidos: c((r) => r.excluido),
      enSorteo: c((r) => r.llego && !r.excluido && r.numero),
      conNumero: c((r) => r.confirmo && r.numero && !r.excluido),
      sinNumero: c((r) => r.asiste && !r.numero && r.origen !== 'recepcion'),
      vegetarianos: c((r) => r.asiste && r.preferencia === 'Vegetariano/a'),
      celiacos: c((r) => r.asiste && r.preferencia === 'Celíaco/a'),
      alergias: c((r) => r.asiste && (r.alergia || '').trim()),
    }
  }, [datos])

  const porLocal = useMemo(() => {
    if (!datos) return []
    const m = new Map()
    datos.forEach((r) => {
      if (!m.has(r.area))
        m.set(r.area, { area: r.area, empleados: 0, confirmaron: 0, asistieron: 0, noAsistieron: 0, sinAnotarse: 0, dijeronNo: 0, sinResponder: 0 })
      const x = m.get(r.area)
      x.empleados++
      if (r.confirmo) x.confirmaron++
      if (r.confirmo && r.llego) x.asistieron++
      if (r.confirmo && !r.llego) x.noAsistieron++
      if (r.enRecepcion) x.sinAnotarse++
      if (r.dijoNo) x.dijeronNo++
      if (r.sinResponder) x.sinResponder++
    })
    return [...m.values()].sort((a, b) => ordenArea(a.area, b.area))
  }, [datos])

  const listas = useMemo(() => {
    if (!datos) return {}
    // Todas las listas salen, de entrada, en el orden en que se fueron anotando en el formulario
    // (los que no se anotaron quedan al final, por nombre)
    const porInscripcion = (a, b) =>
      (a.inscripto || '9999').localeCompare(b.inscripto || '9999') || a.nombre.localeCompare(b.nombre, 'es')
    const l = (f) => datos.filter(f).sort(porInscripcion)
    return {
      inscriptos: l((r) => r.respondio && r.origen !== 'recepcion'),
      asistieron: l((r) => r.llego),
      noAsistieron: l((r) => r.confirmo && !r.llego),
      sinResponder: l((r) => r.sinResponder || r.dijoNo),
      ganadores: datos.filter((r) => r.gano).sort((a, b) => (a.gano_en || '').localeCompare(b.gano_en || '')),
      excluidos: l((r) => r.excluido),
      comidas: l((r) => r.asiste && ['Vegetariano/a', 'Celíaco/a'].includes(r.preferencia)),
      alergias: l((r) => r.asiste && (r.alergia || '').trim()),
    }
  }, [datos])

  // Número de inscripción de cada persona (1 = la primera que se anotó)
  const nroInscripcion = useMemo(() => {
    const m = new Map()
    ;(listas.inscriptos || []).forEach((r, i) => m.set(r.dni, i + 1))
    return m
  }, [listas])

  // Orden al tocar los títulos de la tabla
  const [orden, setOrden] = useState({ col: '', asc: true })
  const ordenar = (col) =>
    setOrden((o) => (o.col === col ? (o.asc ? { col, asc: false } : { col: '', asc: true }) : { col, asc: true }))

  const filas = useMemo(() => {
    let l = listas[vista] || []
    if (filtroLocal) l = l.filter((r) => r.area === filtroLocal)
    if (filtroResp === 'confirmo') l = l.filter((r) => r.asiste)
    if (filtroResp === 'no') l = l.filter((r) => r.dijoNo)
    if (filtroResp === 'llego') l = l.filter((r) => r.llego)
    if (filtroResp === 'nollego') l = l.filter((r) => r.asiste && !r.llego)
    const q = sinTildes(buscar.trim())
    if (q) l = l.filter((r) => sinTildes(`${r.nombre} ${r.dni} ${r.area} ${r.numero ?? ''}`).includes(q))
    if (!orden.col) return l
    const valor = (r) => {
      switch (orden.col) {
        case 'nro': return nroInscripcion.get(r.dni) ?? Infinity
        case 'orden': return (listas.ganadores || []).indexOf(r)
        case 'dni': return Number(r.dni) || 0
        case 'numero': return r.numero ?? Infinity
        case 'estado': return r.llego ? 'Llegó' : r.confirmo ? 'Confirmó' : r.dijoNo ? 'No asiste' : 'Sin responder'
        default: return r[orden.col] ?? ''
      }
    }
    const comparar = (a, b) => {
      if (orden.col === 'area') return ordenArea(a.area, b.area)
      const va = valor(a)
      const vb = valor(b)
      if (typeof va === 'number' && typeof vb === 'number') return va - vb
      if (va === '' && vb !== '') return 1
      if (vb === '' && va !== '') return -1
      return String(va).localeCompare(String(vb), 'es')
    }
    return [...l].sort((a, b) => (orden.asc ? comparar(a, b) : -comparar(a, b)))
  }, [listas, vista, buscar, filtroLocal, filtroResp, orden, nroInscripcion])

  async function deshacer(r) {
    if (!window.confirm(`¿Quitar la llegada de ${r.nombre}? Deja de participar del sorteo.`)) return
    try {
      await llamar('desmarcar_llegada', { p_clave: clave, p_dni: r.dni }, 2)
      cargar()
    } catch {
      setError('No se pudo deshacer. Probá de nuevo.')
    }
  }

  async function descargarExcel() {
    setBajando(true)
    try {
      const XLSX = await import('xlsx')
      const persona = (r) => ({
        Nombre: r.nombre,
        DNI: r.dni,
        'Local / Área': r.area,
        Puesto: r.puesto || '',
        'Número sorteo': r.numero ?? '',
        Respuesta: r.sinResponder ? 'Sin responder' : r.dijoNo ? 'No asiste' : r.enRecepcion ? 'Llegó sin anotarse' : 'Confirmó',
        'Asistió': r.llego ? 'Sí' : 'No',
        'Hora llegada': hora(r.llegada),
        Comida: r.preferencia || '',
        Alergia: r.alergia || '',
        'Excluido del sorteo': r.excluido ? 'Sí' : '',
        'Ganó sorteo': r.gano ? 'Sí' : '',
        'Fecha inscripción': fechaHora(r.inscripto),
      })
      const personaBase = persona
      const persona2 = (r) => {
        const o = personaBase(r)
        if (!sorteoOn) {
          delete o['Número sorteo']
          delete o['Excluido del sorteo']
          delete o['Ganó sorteo']
        }
        if (!asistOn) {
          delete o['Asistió']
          delete o['Hora llegada']
          if (o.Respuesta === 'Llegó sin anotarse') o.Respuesta = 'Confirmó'
        }
        return o
      }
      const hoja = (filas, anchos) => {
        const ws = XLSX.utils.json_to_sheet(filas)
        ws['!cols'] = anchos.map((w) => ({ wch: w }))
        return ws
      }
      const anchosPersona = [32, 11, 18, 22, 14, 22, 9, 13, 15, 22, 18, 12, 18]
      const wb = XLSX.utils.book_new()
      const resumen = [
        { Dato: 'Empleados en la lista', Cantidad: t.empleados },
        { Dato: 'Confirmaron por formulario', Cantidad: t.confirmaron },
        ...(asistOn
          ? [
              { Dato: 'Asistieron (total)', Cantidad: t.asistieron },
              { Dato: 'Confirmaron y asistieron', Cantidad: t.asistieronConfirmados },
              { Dato: 'Confirmaron y no asistieron', Cantidad: t.noAsistieron },
              { Dato: 'Llegaron sin anotarse', Cantidad: t.enRecepcion },
            ]
          : []),
        { Dato: 'Dijeron que no', Cantidad: t.dijeronNo },
        { Dato: 'Sin responder', Cantidad: t.sinResponder },
        { Dato: 'Vegetarianos', Cantidad: t.vegetarianos },
        { Dato: 'Celíacos', Cantidad: t.celiacos },
        { Dato: 'Con alergias', Cantidad: t.alergias },
        ...(sorteoOn ? [{ Dato: 'Participan del sorteo', Cantidad: asistOn ? t.enSorteo : t.conNumero }] : []),
        { Dato: 'Datos al', Cantidad: fechaHora(new Date().toISOString()) },
      ]
      XLSX.utils.book_append_sheet(wb, hoja(resumen, [34, 18]), 'Resumen')
      XLSX.utils.book_append_sheet(
        wb,
        hoja(
          porLocal.map((x) =>
            asistOn
              ? {
                  'Local / Área': x.area,
                  Empleados: x.empleados,
                  Confirmaron: x.confirmaron,
                  Asistieron: x.asistieron,
                  'No asistieron': x.noAsistieron,
                  '% asistencia': pct(x.asistieron, x.confirmaron),
                  'Llegaron sin anotarse': x.sinAnotarse,
                }
              : {
                  'Local / Área': x.area,
                  Empleados: x.empleados,
                  Confirmaron: x.confirmaron,
                  'Dijeron que no': x.dijeronNo,
                  'Sin responder': x.sinResponder,
                }
          ),
          [22, 11, 12, 12, 14, 13, 24]
        ),
        'Por local'
      )
      XLSX.utils.book_append_sheet(
        wb,
        hoja(listas.inscriptos.map((r, i) => ({ '#': i + 1, ...persona2(r) })), [6, ...anchosPersona]),
        'Inscriptos'
      )
      if (asistOn) {
        XLSX.utils.book_append_sheet(wb, hoja(listas.asistieron.map(persona2), anchosPersona), 'Asistieron')
        XLSX.utils.book_append_sheet(wb, hoja(listas.noAsistieron.map(persona2), anchosPersona), 'No asistieron')
      }
      if (sorteoOn) {
        XLSX.utils.book_append_sheet(
          wb,
          hoja(listas.ganadores.map((r, i) => ({ Orden: i + 1, ...persona2(r), 'Hora del sorteo': hora(r.gano_en) })), [8, ...anchosPersona, 15]),
          'Ganadores'
        )
      }
      XLSX.utils.book_append_sheet(wb, hoja(listas.comidas.map(persona2), anchosPersona), 'Comidas especiales')
      XLSX.utils.book_append_sheet(wb, hoja(listas.alergias.map(persona2), anchosPersona), 'Alergias')
      XLSX.utils.book_append_sheet(wb, hoja(datos.map(persona2), anchosPersona), 'Todos')
      const f = new Date()
      const sello = `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}-${String(f.getDate()).padStart(2, '0')}_${String(f.getHours()).padStart(2, '0')}${String(f.getMinutes()).padStart(2, '0')}`
      const evento = String(cfg?.titulo || 'evento').toLowerCase().replace(/[^a-z0-9ñ]+/g, '-')
      XLSX.writeFile(wb, `inscriptos-${evento}_${sello}.xlsx`)
    } catch {
      setError('No se pudo generar el Excel.')
    } finally {
      setBajando(false)
    }
  }

  if (!datos) {
    return (
      <main className="pagina">
        <p className="texto-suave">{error || 'Cargando…'}</p>
      </main>
    )
  }

  const tarjetas = asistOn
    ? [
        { titulo: 'Asistieron', valor: t.asistieron, detalle: `${pct(t.asistieronConfirmados, t.confirmaron)} de los que confirmaron`, destacada: true },
        { titulo: 'Confirmaron', valor: t.confirmaron, detalle: `de ${t.empleados} empleados` },
        { titulo: 'Confirmaron y no vinieron', valor: t.noAsistieron, detalle: 'todavía no llegaron' },
        ...(sorteoOn ? [{ titulo: 'En el sorteo', valor: t.enSorteo, detalle: `${t.excluidos} excluidos` }] : []),
        { titulo: 'Llegaron sin anotarse', valor: t.enRecepcion, detalle: sorteoOn ? 'sin número, no participan' : 'sin formulario' },
        { titulo: 'Dijeron que no', valor: t.dijeronNo, detalle: `${t.sinResponder} sin responder` },
      ]
    : [
        { titulo: 'Confirmaron', valor: t.confirmaron, detalle: `de ${t.empleados} invitados`, destacada: true },
        ...(sorteoOn ? [{ titulo: 'Con número de sorteo', valor: t.conNumero, detalle: `${t.excluidos} excluidos` }] : []),
        { titulo: 'Dijeron que no', valor: t.dijeronNo, detalle: 'no asisten' },
        { titulo: 'Sin responder', valor: t.sinResponder, detalle: 'todavía no completaron' },
        { titulo: 'Comidas especiales', valor: t.vegetarianos + t.celiacos, detalle: `${t.vegetarianos} vegetarianos · ${t.celiacos} celíacos` },
        { titulo: 'Con alergias', valor: t.alergias, detalle: 'ver filtro Alergias' },
      ]

  const pestanas = [
    ['inscriptos', `Inscriptos (${listas.inscriptos.length})`],
    ...(asistOn
      ? [
          ['asistieron', `Asistieron (${listas.asistieron.length})`],
          ['noAsistieron', `No asistieron (${listas.noAsistieron.length})`],
        ]
      : []),
    ['sinResponder', `No viene / No confirmaron (${listas.sinResponder.length})`],
    ...(sorteoOn
      ? [
          ['ganadores', `Ganadores (${listas.ganadores.length})`],
          ['excluidos', `Excluidos (${listas.excluidos.length})`],
        ]
      : []),
    ['comidas', `Comidas (${listas.comidas.length})`],
    ['alergias', `Alergias (${listas.alergias.length})`],
  ]

  const Th = ({ k, children }) => (
    <th className="ordenable" onClick={() => ordenar(k)} title="Tocá para ordenar">
      {children}
      <span className="flecha-orden">{orden.col === k ? (orden.asc ? ' ▲' : ' ▼') : ' ↕'}</span>
    </th>
  )

  const conComida = ['inscriptos', 'asistieron', 'noAsistieron', 'comidas'].includes(vista)
  const conAlergia = ['inscriptos', 'asistieron', 'noAsistieron', 'alergias'].includes(vista)
  const conEstado = ['inscriptos', 'sinResponder', 'excluidos', 'comidas', 'alergias'].includes(vista)
  const estado = (r) =>
    r.llego ? 'Llegó' : r.confirmo ? 'Confirmó' : r.dijoNo ? 'No asiste' : 'Sin responder'

  return (
    <main className="panel">
      <div className="panel-cabecera">
        <div>
          <h1 className="titulo panel-titulo">Panel de asistencia</h1>
          <p className="texto-suave chico">
            Actualizado a las {actualizado?.toLocaleTimeString('es-AR')} · se actualiza solo cada 20 segundos
            {error && <span className="error"> · {error}</span>}
          </p>
        </div>
        <div className="panel-acciones">
          <button className="boton boton-chico" onClick={descargarExcel} disabled={bajando}>
            {bajando ? 'GENERANDO…' : 'DESCARGAR EXCEL'}
          </button>
          <button className="boton-mini" onClick={cargar}>Actualizar</button>
          <button className="boton-mini" onClick={salir}>Salir</button>
        </div>
      </div>

      <div className="tarjetas">
        {tarjetas.map((c, i) => (
          <motion.div
            key={c.titulo}
            className={'tarjeta-dato' + (c.destacada ? ' destacada' : '')}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: i * 0.05 }}
          >
            <p className="dato-titulo">{c.titulo}</p>
            <p className="dato-valor">{c.valor}</p>
            <p className="dato-detalle">{c.detalle}</p>
          </motion.div>
        ))}
      </div>

      <section className="bloque">
        <div className="pestanas">
          {pestanas.map(([k, txt]) => (
            <button
              key={k}
              className={'pestana' + (vista === k ? ' activa' : '')}
              onClick={() => {
                setVista(k)
                setOrden({ col: '', asc: true })
              }}
            >
              {txt}
            </button>
          ))}
        </div>
        {vista === 'comidas' && (
          <div className="resumen-comidas">
            {['Vegetariano/a', 'Celíaco/a'].map((p) => {
              const todos = listas.comidas.filter((r) => r.preferencia === p)
              return (
                <div key={p} className="tarjeta-dato">
                  <p className="dato-titulo">{p === 'Vegetariano/a' ? 'Vegetarianos' : 'Celíacos'}</p>
                  <p className="dato-valor">{todos.length}</p>
                  <p className="dato-detalle">{asistOn ? `${todos.filter((r) => r.llego).length} ya llegaron` : 'confirmados'}</p>
                </div>
              )
            })}
          </div>
        )}
        <input
          className="campo buscador"
          placeholder={sorteoOn ? 'Buscar por nombre, DNI, local o número' : 'Buscar por nombre, DNI o local'}
          value={buscar}
          onChange={(e) => setBuscar(e.target.value)}
        />
        <div className="filtros">
          <select className="campo" value={filtroLocal} onChange={(e) => setFiltroLocal(e.target.value)}>
            <option value="">Todos los locales / áreas</option>
            {porLocal.map((x) => (
              <option key={x.area} value={x.area}>{x.area}</option>
            ))}
          </select>
          <select className="campo" value={filtroResp} onChange={(e) => setFiltroResp(e.target.value)}>
            <option value="">Todas las respuestas</option>
            <option value="confirmo">Confirmaron que van</option>
            <option value="no">Dijeron que no van</option>
            {asistOn && <option value="llego">Ya llegaron</option>}
            {asistOn && <option value="nollego">Confirmaron y no llegaron</option>}
          </select>
          {(filtroLocal || filtroResp || buscar) && (
            <button
              className="boton-mini"
              onClick={() => {
                setFiltroLocal('')
                setFiltroResp('')
                setBuscar('')
              }}
            >
              Limpiar filtros
            </button>
          )}
          <span className="texto-suave chico">{filas.length} personas</span>
        </div>
        <div className="tabla-scroll">
          <table className="tabla">
            <thead>
              <tr>
                {vista === 'ganadores' ? <Th k="orden">Orden</Th> : <Th k="nro">#</Th>}
                <Th k="nombre">Nombre</Th>
                <Th k="dni">DNI</Th>
                <Th k="area">Local / Área</Th>
                {sorteoOn && <Th k="numero">N° sorteo</Th>}
                {vista !== 'ganadores' && <Th k="inscripto">Se anotó</Th>}
                {vista === 'asistieron' && <Th k="llegada">Llegada</Th>}
                {conComida && <Th k="preferencia">Comida</Th>}
                {conAlergia && <Th k="alergia">Alergia</Th>}
                {conEstado && <Th k="estado">Estado</Th>}
                {vista === 'asistieron' && <th></th>}
              </tr>
            </thead>
            <tbody>
              {filas.map((r) => (
                <tr key={r.dni}>
                  {vista === 'ganadores' ? (
                    <td className="dorado">{listas.ganadores.indexOf(r) + 1}°</td>
                  ) : (
                    <td className="dorado">{nroInscripcion.get(r.dni) || '–'}</td>
                  )}
                  <td>
                    {r.nombre}
                    {r.excluido && <span className="etiqueta-chica">excluido</span>}
                    {r.enRecepcion && <span className="etiqueta-chica">sin anotarse</span>}
                    {r.gano && <span className="etiqueta-chica oro">ganó</span>}
                  </td>
                  <td>{r.dni}</td>
                  <td>{r.area}</td>
                  {sorteoOn && <td className="dorado">{r.numero ? formatoNumero(r.numero) : ''}</td>}
                  {vista !== 'ganadores' && <td>{r.origen === 'recepcion' ? '' : fechaHora(r.inscripto)}</td>}
                  {vista === 'asistieron' && <td>{hora(r.llegada)}</td>}
                  {conComida && <td>{r.preferencia || ''}</td>}
                  {conAlergia && <td>{r.alergia || ''}</td>}
                  {conEstado && <td>{estado(r)}</td>}
                  {vista === 'asistieron' && (
                    <td>
                      <button className="boton-mini" onClick={() => deshacer(r)}>Deshacer</button>
                    </td>
                  )}
                </tr>
              ))}
              {!filas.length && (
                <tr>
                  <td colSpan={12} className="texto-suave">Nadie por acá todavía.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="bloque">
        <div className="pestanas">
          <button className={'pestana' + (verLocales ? ' activa' : '')} onClick={() => setVerLocales((v) => !v)}>
            Por local / área {verLocales ? '▴' : '▾'}
          </button>
        </div>
        {verLocales && (
        <div className="tabla-scroll">
          <table className="tabla">
            <thead>
              <tr>
                <th>Local / Área</th>
                <th>Invitados</th>
                <th>Confirmaron</th>
                {asistOn ? (
                  <>
                    <th>Asistieron</th>
                    <th>No asistieron</th>
                    <th>%</th>
                    <th>Sin anotarse</th>
                  </>
                ) : (
                  <>
                    <th>Dijeron que no</th>
                    <th>Sin responder</th>
                    <th>% confirmó</th>
                  </>
                )}
              </tr>
            </thead>
            <tbody>
              {porLocal.map((x) => {
                const p = asistOn ? pct(x.asistieron, x.confirmaron) : pct(x.confirmaron, x.empleados)
                return (
                  <tr key={x.area}>
                    <td>{x.area}</td>
                    <td>{x.empleados}</td>
                    <td className={asistOn ? '' : 'dorado'}>{x.confirmaron}</td>
                    {asistOn ? (
                      <>
                        <td className="dorado">{x.asistieron}</td>
                        <td>{x.noAsistieron}</td>
                      </>
                    ) : (
                      <>
                        <td>{x.dijeronNo}</td>
                        <td>{x.sinResponder}</td>
                      </>
                    )}
                    <td>
                      <div className="barra"><span style={{ width: p === '–' ? 0 : p }} /></div>
                      {p}
                    </td>
                    {asistOn && <td>{x.sinAnotarse || ''}</td>}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        )}
      </section>

      <Configuracion
        clave={clave}
        cfg={cfg}
        sinNumero={t.sinNumero}
        alGuardar={() => {
          leerCfg()
          cargar()
        }}
      />
      <Reinicio clave={clave} alTerminar={cargar} sorteoOn={sorteoOn} asistOn={asistOn} />
      <Nomina clave={clave} alTerminar={cargar} />
    </main>
  )
}

const OPCIONES_REINICIO = [
  {
    id: 'sorteo',
    titulo: 'Reiniciar sorteo',
    texto: 'Borra los ganadores. Todos los presentes vuelven a participar.',
  },
  {
    id: 'asistencia',
    titulo: 'Reiniciar asistencia',
    texto: 'Borra las llegadas marcadas en la tablet y los ganadores. Las inscripciones y números del formulario se mantienen.',
  },
  {
    id: 'todo',
    titulo: 'Reiniciar todo',
    texto: 'Borra inscripciones, números, llegadas y ganadores. Queda como nuevo. La lista de empleados, los excluidos y la configuración no se tocan.',
  },
]

function Reinicio({ clave, alTerminar, sorteoOn, asistOn }) {
  const [abierto, setAbierto] = useState(false)
  const [opcion, setOpcion] = useState(null)
  const [claveReinicio, setClaveReinicio] = useState('')
  const [confirmacion, setConfirmacion] = useState('')
  const [trabajando, setTrabajando] = useState(false)
  const [mensaje, setMensaje] = useState(null)

  const opciones = OPCIONES_REINICIO.filter(
    (o) => o.id === 'todo' || (o.id === 'sorteo' && sorteoOn) || (o.id === 'asistencia' && asistOn)
  )
  const elegida = opciones.find((o) => o.id === opcion)
  const listo = elegida && claveReinicio.trim() && confirmacion.trim().toUpperCase() === 'BORRAR'

  async function ejecutar() {
    if (!listo) return
    setTrabajando(true)
    setMensaje(null)
    try {
      const r = await llamar('reiniciar_datos', { p_clave_panel: clave, p_clave_reinicio: claveReinicio.trim(), p_que: opcion }, 1)
      if (!r?.ok) {
        setMensaje({ error: true, texto: r?.error || 'No se pudo borrar.' })
      } else {
        setMensaje({ error: false, texto: `Listo: ${elegida.titulo.toLowerCase()} hecho. Si la pantalla del sorteo está abierta, apretá F5.` })
        setOpcion(null)
        setClaveReinicio('')
        setConfirmacion('')
        alTerminar()
      }
    } catch {
      setMensaje({ error: true, texto: 'No se pudo conectar. Probá de nuevo.' })
    } finally {
      setTrabajando(false)
    }
  }

  return (
    <section className="bloque herramientas">
      <button className="boton-mini" onClick={() => setAbierto((a) => !a)}>
        {abierto ? 'Ocultar herramientas' : 'Herramientas: borrar datos de prueba'}
      </button>
      {abierto && (
        <div className="herramientas-caja">
          <div className="opciones-reinicio">
            {opciones.map((o) => (
              <button
                key={o.id}
                className={'opcion-reinicio' + (opcion === o.id ? ' sel' : '') + (o.id === 'todo' ? ' peligro' : '')}
                onClick={() => {
                  setOpcion(o.id)
                  setMensaje(null)
                }}
              >
                <span className="opcion-titulo">{o.titulo}</span>
                <span className="opcion-texto">{o.texto}</span>
              </button>
            ))}
          </div>
          {elegida && (
            <div className="confirmar-reinicio">
              <p className="texto-suave chico">Esto no se puede deshacer. Si querés guardar los datos, descargá el Excel antes.</p>
              <label className="etiqueta" htmlFor="claveReinicio">Clave de reinicio</label>
              <input
                id="claveReinicio"
                className="campo"
                type="password"
                value={claveReinicio}
                onChange={(e) => setClaveReinicio(e.target.value)}
              />
              <label className="etiqueta" htmlFor="confirmacion">Escribí BORRAR para confirmar</label>
              <input
                id="confirmacion"
                className="campo"
                autoComplete="off"
                value={confirmacion}
                onChange={(e) => setConfirmacion(e.target.value)}
              />
              <button className="boton boton-peligro" disabled={!listo || trabajando} onClick={ejecutar}>
                {trabajando ? 'BORRANDO…' : elegida.titulo.toUpperCase()}
              </button>
            </div>
          )}
          {mensaje && <p className={mensaje.error ? 'error' : 'ok-msg'}>{mensaje.texto}</p>}
        </div>
      )}
    </section>
  )
}
