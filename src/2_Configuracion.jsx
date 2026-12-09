import { useEffect, useState } from 'react'
import { llamar } from './supabase.js'

// Panel > Configuración del evento: interruptores y datos que se muestran en el formulario.

const CAMPOS = [
  ['titulo', 'Título grande', 'CENA'],
  ['subtitulo', 'Subtítulo', 'DE FIN DE AÑO'],
  ['fecha', 'Fecha que se muestra', '14 | 12'],
  ['hora', 'Hora', '21:00 HS'],
  ['lugar', 'Lugar', 'DOT BAIRES SHOPPING · MALDINI'],
  ['direccion', 'Dirección', 'Vedia 3600, 3er piso, CABA'],
]

// "2026-12-12 23:59:59" <-> "2026-12-12T23:59" (formato del campo de fecha y hora)
const aCampo = (v) => String(v || '').trim().replace(' ', 'T').slice(0, 16)
const aBase = (v) => (v ? v.replace('T', ' ') + ':59' : '')

function Interruptor({ activo, onChange, titulo, texto }) {
  return (
    <button type="button" className={'interruptor' + (activo ? ' activo' : '')} onClick={() => onChange(!activo)}>
      <span className="interruptor-pista">
        <span className="interruptor-bola" />
      </span>
      <span className="interruptor-texto">
        <span className="opcion-titulo">
          {titulo}: {activo ? 'ACTIVADO' : 'DESACTIVADO'}
        </span>
        <span className="opcion-texto">{texto}</span>
      </span>
    </button>
  )
}

export default function Configuracion({ clave, cfg, sinNumero, alGuardar }) {
  const [abierto, setAbierto] = useState(false)
  const [v, setV] = useState({})
  const [guardando, setGuardando] = useState(false)
  const [mensaje, setMensaje] = useState(null)

  useEffect(() => {
    if (cfg) setV({ ...cfg, cierre_inscripcion: aCampo(cfg.cierre_inscripcion) })
  }, [cfg, abierto])

  const cambiar = (k, val) => {
    setV((x) => ({ ...x, [k]: val }))
    setMensaje(null)
  }

  async function guardar() {
    setGuardando(true)
    setMensaje(null)
    try {
      const valores = {}
      CAMPOS.forEach(([k]) => (valores[k] = v[k] ?? ''))
      valores.cierre_inscripcion = aBase(v.cierre_inscripcion)
      valores.inscripcion_abierta = v.inscripcion_abierta === 'si' ? 'si' : 'no'
      valores.sorteo_activo = v.sorteo_activo === 'no' ? 'no' : 'si'
      valores.asistencia_activa = v.asistencia_activa === 'no' ? 'no' : 'si'
      const r = await llamar('guardar_config', { p_clave_panel: clave, p_valores: valores }, 1)
      if (!r?.ok) setMensaje({ error: true, texto: r?.error || 'No se pudo guardar.' })
      else {
        setMensaje({ error: false, texto: 'Guardado. Los cambios ya se ven en el formulario (recargá la página).' })
        alGuardar()
      }
    } catch {
      setMensaje({ error: true, texto: 'No se pudo conectar. Probá de nuevo.' })
    } finally {
      setGuardando(false)
    }
  }

  async function darNumeros() {
    if (!window.confirm(`¿Dar número de sorteo a los ${sinNumero} inscriptos que no tienen?`)) return
    setGuardando(true)
    try {
      const r = await llamar('asignar_numeros_faltantes', { p_clave_panel: clave }, 1)
      setMensaje({ error: false, texto: `Listo: se asignaron ${r?.asignados ?? 0} números.` })
      alGuardar()
    } catch {
      setMensaje({ error: true, texto: 'No se pudo asignar. Probá de nuevo.' })
    } finally {
      setGuardando(false)
    }
  }

  const sorteoGuardado = cfg?.sorteo_activo !== 'no'

  return (
    <section className="bloque herramientas">
      <button className="boton-mini" onClick={() => setAbierto((a) => !a)}>
        {abierto ? 'Ocultar configuración' : 'Configuración del evento'}
      </button>
      {abierto && (
        <div className="herramientas-caja">
          <div className="opciones-reinicio">
            <Interruptor
              titulo="Sorteo"
              activo={v.sorteo_activo !== 'no'}
              onChange={(a) => cambiar('sorteo_activo', a ? 'si' : 'no')}
              texto="Activado: el formulario da número de sorteo y funciona la ruleta. Desactivado: solo confirma la asistencia."
            />
            <Interruptor
              titulo="Control de asistencia (tablet)"
              activo={v.asistencia_activa !== 'no'}
              onChange={(a) => cambiar('asistencia_activa', a ? 'si' : 'no')}
              texto="Activado: la tablet de recepción registra quién llegó (y solo los que llegaron participan del sorteo)."
            />
            <Interruptor
              titulo="Inscripción"
              activo={v.inscripcion_abierta === 'si'}
              onChange={(a) => cambiar('inscripcion_abierta', a ? 'si' : 'no')}
              texto="Desactivado: el formulario queda cerrado aunque no haya llegado la fecha límite."
            />
          </div>

          <div className="grilla-config">
            {CAMPOS.map(([k, etiqueta, ejemplo]) => (
              <label key={k}>
                <span className="etiqueta">{etiqueta}</span>
                <input className="campo" value={v[k] ?? ''} placeholder={ejemplo} onChange={(e) => cambiar(k, e.target.value)} />
              </label>
            ))}
            <label>
              <span className="etiqueta">Cierre de la inscripción (hora de Argentina)</span>
              <input
                className="campo"
                type="datetime-local"
                value={v.cierre_inscripcion ?? ''}
                onChange={(e) => cambiar('cierre_inscripcion', e.target.value)}
              />
            </label>
          </div>

          <button className="boton" disabled={guardando} onClick={guardar}>
            {guardando ? 'GUARDANDO…' : 'GUARDAR CONFIGURACIÓN'}
          </button>

          {sorteoGuardado && sinNumero > 0 && (
            <div className="confirmar-reinicio">
              <p className="texto-suave chico" style={{ marginTop: 0 }}>
                Hay {sinNumero} inscriptos sin número de sorteo (se anotaron cuando el sorteo estaba desactivado).
              </p>
              <button className="boton secundario" disabled={guardando} onClick={darNumeros}>
                DARLES NÚMERO DE SORTEO
              </button>
            </div>
          )}

          {mensaje && <p className={mensaje.error ? 'error' : 'ok-msg'}>{mensaje.texto}</p>}
        </div>
      )}
    </section>
  )
}
