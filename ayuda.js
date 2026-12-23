// Contenido de la pantalla Ayuda (texto plano: la app lo escapa con esc()).
// Cada sección trae roles: se muestra solo a esos roles. Fuente: la misma de la guía en PDF.
window.AYUDA = {
 "version": "2026-12-23",
 "secciones": [
  {
   "id": "empezar",
   "titulo": "Para empezar",
   "icono": "🚀",
   "roles": [
    "administrador",
    "propietario"
   ],
   "bloques": [
    {
     "tipo": "p",
     "texto": "Entra con tu correo y contraseña. Arriba verás tu rol. El botón Salir cierra tu sesión."
    },
    {
     "tipo": "li",
     "texto": "Android: en Chrome abre el menú ⋮ y elige Instalar app."
    },
    {
     "tipo": "li",
     "texto": "iPhone o iPad: en Safari toca Compartir y elige Agregar a pantalla de inicio. En Mac: Archivo, Agregar al Dock."
    },
    {
     "tipo": "li",
     "texto": "Cuando haya una versión nueva, abre la app dos veces para que se actualice."
    },
    {
     "tipo": "aviso",
     "texto": "Los mensajes de error están en español y dicen qué pasó. Léelos antes de volver a intentar."
    }
   ]
  },
  {
   "id": "cobranza",
   "titulo": "Cobranza: lo que hay que cobrar",
   "icono": "💬",
   "roles": [
    "administrador",
    "propietario"
   ],
   "bloques": [
    {
     "tipo": "p",
     "texto": "La lista muestra lo pendiente de cobro, con el mayor atraso arriba."
    },
    {
     "tipo": "li",
     "texto": "En gracia: el inquilino paga la renta sin recargo hasta el día 14 del mes."
    },
    {
     "tipo": "li",
     "texto": "Vencido: desde el día 15 se suma un recargo por cada semana de atraso (hoy $50). El sistema calcula el total; no lo cambies a mano."
    },
    {
     "tipo": "li",
     "texto": "Para cobrar, toca Registrar pago, elige la fecha y el método y guarda. No hay pagos parciales: se cobra el cargo completo."
    },
    {
     "tipo": "li",
     "texto": "Si un cuarto sale en el mismo mes que entra otro inquilino, verás dos cargos del mismo cuarto. Cada uno es de una persona: cobra el que corresponde."
    },
    {
     "tipo": "li",
     "texto": "Si un cargo de enero trae descuento, es el Pronto Pago que aprobó el propietario. No lo modifiques."
    },
    {
     "tipo": "li",
     "texto": "Después de registrar un pago aparece el panel Pago registrado; toca Enviar recibo por WhatsApp: se abre WhatsApp con el mensaje escrito (nombre, cuarto, mes, renta, recargo o descuento si los hubo, total, fecha y método) y solo tocas Enviar. El panel se queda abierto hasta que tocas Cerrar. La app nunca manda nada sola. Si tienes WhatsApp Business, el mensaje sale de la cuenta del dispositivo donde se abre."
    },
    {
     "tipo": "li",
     "texto": "Si el inquilino no tiene un teléfono válido, la app avisa y no abre WhatsApp. Corrígelo en Más › Inquilinos › Editar datos."
    },
    {
     "tipo": "li",
     "texto": "Con más de un edificio o piso, usa el filtro de edificio y piso (ver Filtrar por edificio y piso)."
    }
   ]
  },
  {
   "id": "seguimiento",
   "titulo": "Seguimiento y WhatsApp",
   "icono": "📲",
   "roles": [
    "administrador",
    "propietario"
   ],
   "bloques": [
    {
     "tipo": "p",
     "texto": "Anota cada vez que contactes a un inquilino que debe, para que no se pierda el hilo."
    },
    {
     "tipo": "li",
     "texto": "Toca Anotar contacto, elige el medio (WhatsApp, llamada o en persona), escribe qué se habló y, si prometió pagar, la fecha de la promesa (máximo 30 días)."
    },
    {
     "tipo": "li",
     "texto": "Verás el último contacto de cada cargo. Si la fecha prometida pasa y no pagó, aparece Promesa vencida."
    },
    {
     "tipo": "li",
     "texto": "Los cargos vencidos sin contacto en 7 días o más, o con la promesa vencida, quedan marcados como Requiere seguimiento."
    },
    {
     "tipo": "li",
     "texto": "Botón WhatsApp: elige el tipo de mensaje (recordatorio, vencido o promesa vencida), revísalo, edítalo si quieres y se abre WhatsApp. Tú lo envías; la app nunca manda nada sola."
    },
    {
     "tipo": "li",
     "texto": "Si el inquilino no tiene un teléfono válido, la app avisa. Corrígelo en Más › Inquilinos › Editar datos."
    },
    {
     "tipo": "li",
     "texto": "Si anotaste un contacto por error, bórralo dentro de las 24 horas siguientes. Después pídelo al propietario."
    }
   ]
  },
  {
   "id": "pagos",
   "titulo": "Pagos",
   "icono": "💵",
   "roles": [
    "administrador",
    "propietario"
   ],
   "bloques": [
    {
     "tipo": "li",
     "texto": "Consulta los pagos por mes y busca por cuarto o por nombre."
    },
    {
     "tipo": "li",
     "texto": "El candado 🔒 indica un mes cerrado: sus pagos ya no se editan."
    },
    {
     "tipo": "li",
     "texto": "Un cargo pendiente de un mes cerrado sí se puede cobrar."
    },
    {
     "tipo": "li",
     "texto": "Al guardar un pago (desde Cobranza o desde Pagos) aparece el panel Pago registrado con el cuarto, el mes y el total pagado. Toca Enviar recibo por WhatsApp: se abre WhatsApp con el mensaje escrito y solo tocas Enviar. El panel se queda abierto hasta que tocas Cerrar."
    },
    {
     "tipo": "li",
     "texto": "Si el inquilino no tiene un teléfono válido, el panel lo avisa y solo queda el botón Cerrar. Agrega el teléfono en su ficha (Más › Inquilinos › Editar datos)."
    },
    {
     "tipo": "li",
     "texto": "Para reenviarlo después: en Pagos, cada pago cobrado de un mes que aún no está cerrado tiene su botón Enviar recibo. En un cargo pendiente o en un mes cerrado no aparece."
    },
    {
     "tipo": "li",
     "texto": "Arriba de Pagos está el botón Adelantar pago (ver Adelantar pago)."
    },
    {
     "tipo": "aviso",
     "texto": "Si registraste un pago con un dato equivocado y ya no te deja corregirlo, avisa al propietario. No intentes repetirlo."
    }
   ]
  },
  {
   "id": "cuartos",
   "titulo": "Cuartos",
   "icono": "🛏️",
   "roles": [
    "administrador",
    "propietario"
   ],
   "bloques": [
    {
     "tipo": "p",
     "texto": "Muestra qué cuartos están ocupados, la renta de cada uno y su historial de pagos."
    },
    {
     "tipo": "li",
     "texto": "Los cuartos están en edificios (A, B, C…) y en pisos (planta baja, piso 1…). El código del cuarto lleva la letra del edificio y dos dígitos; no lleva el piso."
    },
    {
     "tipo": "li",
     "texto": "Un cuarto con fecha de apertura futura está Por abrir: no aparece en la lista ni cuenta como vacío hasta que exista. En el bloque Edificios y pisos verás cuántos hay por abrir y desde qué fecha."
    },
    {
     "tipo": "li",
     "texto": "Solo el propietario da de alta, edita o desactiva cuartos y medidores (botón Administrar cuartos). El administrador ve la lista, sin botones de cambio."
    },
    {
     "tipo": "li",
     "texto": "Para corregir el teléfono (10 dígitos), las notas o el depósito de un inquilino, ve a Más › Inquilinos › Editar datos."
    },
    {
     "tipo": "li",
     "texto": "Aquí también se cambia a un inquilino de cuarto (ver más abajo). El alta y la salida de inquilinos se explican en sus propias secciones."
    }
   ]
  },
  {
   "id": "filtro",
   "titulo": "Filtrar por edificio y piso",
   "icono": "🏢",
   "roles": [
    "administrador",
    "propietario"
   ],
   "bloques": [
    {
     "tipo": "li",
     "texto": "En Cobranza, Pagos, Cuartos, Inquilinos, Depósitos, Adelantar pago y Gráficas hay un filtro de edificio y piso (en Gastos y Consumo, solo edificio). Siempre abre en Todos, vuelve a Todos al cambiar de pantalla y no recuerda tu última elección."
    },
    {
     "tipo": "li",
     "texto": "Elige un edificio y, si quieres, un piso. Toca Quitar filtro para volver a ver todo. Si solo hay un edificio con un piso, el filtro no aparece."
    },
    {
     "tipo": "li",
     "texto": "Con un filtro activo, los totales y contadores de la pantalla son solo de ese edificio o piso."
    }
   ]
  },
  {
   "id": "adelantar",
   "titulo": "Adelantar pago",
   "icono": "⏩",
   "roles": [
    "administrador",
    "propietario"
   ],
   "bloques": [
    {
     "tipo": "p",
     "texto": "Sirve para cobrar la renta del mes siguiente cuando el inquilino la paga antes de tiempo."
    },
    {
     "tipo": "li",
     "texto": "Abre Adelantar pago (botón arriba de Pagos, o Más › Adelantar pago): la lista dice quién puede adelantar y, si no puede, el motivo."
    },
    {
     "tipo": "li",
     "texto": "Solo se puede adelantar un mes (el siguiente) y solo si el mes en curso de ese inquilino ya está pagado."
    },
    {
     "tipo": "li",
     "texto": "Para registrarlo toca Registrar pago adelantado, pon la fecha real en que pagó (hoy o hasta 31 días atrás, nunca futura), el método y confirma. Después puedes enviar el recibo por WhatsApp."
    },
    {
     "tipo": "li",
     "texto": "No hay recargo. Si el mes siguiente es enero, el propietario debe haber confirmado antes el Pronto Pago: la lista te avisa y el descuento se aplica solo."
    },
    {
     "tipo": "li",
     "texto": "Quien se va este mes, o tiene un cambio de inquilino el mes siguiente, aparece sin botón y con el motivo."
    },
    {
     "tipo": "aviso",
     "texto": "Un mes con pago adelantado ya no admite cambio de renta ni una salida anterior a él. Si hace falta, avisa al propietario."
    }
   ]
  },
  {
   "id": "alta",
   "titulo": "Nuevo inquilino",
   "icono": "➕",
   "roles": [
    "administrador",
    "propietario"
   ],
   "bloques": [
    {
     "tipo": "li",
     "texto": "Datos obligatorios: cuarto, nombre, teléfono, fecha de ingreso y renta. Refrigerador, internet adicional y depósito son opcionales."
    },
    {
     "tipo": "li",
     "texto": "No pidas ni captures contacto de emergencia, correo o escuela: no se usan."
    },
    {
     "tipo": "li",
     "texto": "Si llega después del día 1, el primer cargo es proporcional a los días que quedan del mes (cuenta el día de llegada) y no lleva recargo. El formulario te muestra el monto antes de guardar; solo cámbialo si el propietario lo indicó."
    },
    {
     "tipo": "li",
     "texto": "Los meses siguientes se crean con Generar cargos (ver Generar cargos del mes)."
    },
    {
     "tipo": "aviso",
     "texto": "Si el cuarto está ocupado, primero registra la salida del inquilino anterior. Si sale y entra otro el mismo mes, funciona sin cambiar nada."
    }
   ]
  },
  {
   "id": "salida",
   "titulo": "Salida de un inquilino",
   "icono": "🚪",
   "roles": [
    "administrador",
    "propietario"
   ],
   "bloques": [
    {
     "tipo": "li",
     "texto": "Indica la fecha de salida y el monto a cobrar del último mes. Es obligatorio: pon 0 si ese mes ya no se cobra."
    },
    {
     "tipo": "li",
     "texto": "Si el cargo de ese mes ya estaba pagado, el sistema avisa y no lo cambia."
    },
    {
     "tipo": "li",
     "texto": "Confirma antes de guardar."
    },
    {
     "tipo": "aviso",
     "texto": "La devolución o retención del depósito la hace el propietario. Avísale cuando alguien salga."
    }
   ]
  },
  {
   "id": "cambio",
   "titulo": "Cambio de cuarto",
   "icono": "🔁",
   "roles": [
    "administrador",
    "propietario"
   ],
   "bloques": [
    {
     "tipo": "p",
     "texto": "Úsalo cuando un inquilino se mueve a otro cuarto. No lo hagas con una salida y un alta."
    },
    {
     "tipo": "li",
     "texto": "En Cuartos, abre el cuarto ocupado y elige Cambiar de cuarto."
    },
    {
     "tipo": "li",
     "texto": "Captura: cuarto nuevo (libre), fecha del cambio, monto a cobrar del último mes en el cuarto que deja (0 si no se cobra) y la renta, refrigerador e internet del cuarto nuevo."
    },
    {
     "tipo": "li",
     "texto": "El primer cargo del cuarto nuevo es proporcional a los días restantes; la app lo muestra antes de guardar."
    },
    {
     "tipo": "li",
     "texto": "La persona conserva su antigüedad, su depósito y su Pronto Pago."
    },
    {
     "tipo": "li",
     "texto": "En el mes del cambio verás dos cargos de la misma persona: es correcto."
    },
    {
     "tipo": "aviso",
     "texto": "Si la app avisa que el cargo del cuarto anterior ya estaba pagado, no se toca. Ajusta el primer cargo del cuarto nuevo con el propietario."
    }
   ]
  },
  {
   "id": "depositos",
   "titulo": "Depósitos",
   "icono": "🏦",
   "roles": [
    "administrador",
    "propietario"
   ],
   "bloques": [
    {
     "tipo": "li",
     "texto": "El depósito es de la persona y la sigue si cambia de cuarto."
    },
    {
     "tipo": "li",
     "texto": "Puedes registrar o corregir el monto recibido y su fecha mientras el depósito siga en guarda."
    },
    {
     "tipo": "li",
     "texto": "La pantalla Depósitos tiene el filtro Pendientes de liquidar: son inquilinos que ya salieron y su depósito sigue en guarda. Avisa al propietario, que es quien lo liquida."
    }
   ]
  },
  {
   "id": "cargos",
   "titulo": "Generar cargos del mes",
   "icono": "✅",
   "roles": [
    "administrador",
    "propietario"
   ],
   "bloques": [
    {
     "tipo": "li",
     "texto": "Al empezar cada mes, abre Cobranza. Si faltan cargos, arriba aparece un aviso con el número de cuartos sin cargo este mes y el botón Generar cargos."
    },
    {
     "tipo": "li",
     "texto": "Toca Generar cargos: crea los cargos que faltan y no duplica los que ya existen. Cuando ya no falta ninguno, el aviso desaparece."
    },
    {
     "tipo": "li",
     "texto": "Si un cuarto sigue sin cargo después de generar, avisa al propietario: puede ser un cuarto sin inquilino vigente o una vigencia mal capturada."
    },
    {
     "tipo": "li",
     "texto": "El propietario revisa dos controles más al cerrar el mes (pantalla Cierre de mes): pagos cuya renta no coincide con su vigencia y cuartos sin cargo el mes anterior. Si notas un cobro con un importe raro, avísale."
    },
    {
     "tipo": "aviso",
     "texto": "No se pueden crear cargos en un mes cerrado."
    }
   ]
  },
  {
   "id": "limites",
   "titulo": "Lo que no puedes hacer",
   "icono": "🔒",
   "roles": [
    "administrador"
   ],
   "bloques": [
    {
     "tipo": "p",
     "texto": "Estas funciones son solo del propietario. Si las necesitas, pídeselas:"
    },
    {
     "tipo": "li",
     "texto": "Gastos, utilidad y gráficas de gastos."
    },
    {
     "tipo": "li",
     "texto": "Cambiar la renta de un cuarto."
    },
    {
     "tipo": "li",
     "texto": "Cerrar o reabrir un mes o un año."
    },
    {
     "tipo": "li",
     "texto": "Aprobar la lista de Pronto Pago y liquidar depósitos."
    },
    {
     "tipo": "li",
     "texto": "Borrar pagos y descargar el respaldo."
    },
    {
     "tipo": "li",
     "texto": "Dar de alta, editar o desactivar cuartos y medidores, ver la pantalla Actividad y cambiar los parámetros (recargo, días de gracia, descuento de Pronto Pago)."
    }
   ]
  },
  {
   "id": "propietario",
   "titulo": "Tareas del propietario",
   "icono": "👤",
   "roles": [
    "propietario"
   ],
   "bloques": [
    {
     "tipo": "p",
     "texto": "Rutina sugerida."
    },
    {
     "tipo": "li",
     "texto": "Cada mes: revisar la cobranza y los contactos pendientes, capturar los gastos del mes (luz, agua, internet y demás) y, cuando termine el mes, cerrarlo."
    },
    {
     "tipo": "li",
     "texto": "Al cerrar un mes, mira primero los controles automáticos que aparecen arriba en Cierre de mes: renta distinta de su vigencia y cuartos sin cargo el mes anterior. Si marcan algo, corrígelo antes de cerrar."
    },
    {
     "tipo": "li",
     "texto": "Cuando se va un inquilino: liquidar su depósito (lo devuelto más lo retenido debe ser igual a lo recibido; si retienes, anota el concepto)."
    },
    {
     "tipo": "li",
     "texto": "Cuando se abre un piso: Cuartos › Administrar cuartos › Nuevo cuarto / varios cuartos (puedes crear varios a la vez, por ejemplo A11 a A20), con su fecha Existe desde. El código no lleva el piso."
    },
    {
     "tipo": "li",
     "texto": "En Administrar cuartos también cambias el piso, el medidor o la fecha de apertura de un cuarto y desactivas los que ya no se usan."
    },
    {
     "tipo": "li",
     "texto": "Medidores: en Administrar cuartos › Medidores da de alta los medidores nuevos (puede ser sin cuartos todavía) y asígnalos a varios cuartos a la vez. Un cuarto con cargos no cambia de medidor."
    },
    {
     "tipo": "li",
     "texto": "Actividad: muestra quién hizo qué, con fecha y hora. Revísala cada semana."
    },
    {
     "tipo": "li",
     "texto": "Parámetros: en Más › Parámetros cambias el recargo, los días de gracia, el monto del descuento de Pronto Pago y otros. La app pide confirmación y el cambio rige desde hoy; el valor anterior queda en el historial. El mes y el día límite del Pronto Pago, la antigüedad y los códigos de país son delicados: se cambian solo por script."
    },
    {
     "tipo": "li",
     "texto": "Con un filtro de edificio o piso activo, Gráficas no muestra utilidad ni gastos generales (no se reparten por edificio); sí ingresos, ocupación, cobranza y luz del edificio."
    },
    {
     "tipo": "li",
     "texto": "Cada mes: descargar el respaldo (JSON y Excel) y guardarlo fuera del repositorio. La app te lo recuerda al entrar y con un punto en Más cuando pasan los días fijados en Más › Parámetros (Días para recordar el respaldo)."
    },
    {
     "tipo": "li",
     "texto": "En diciembre: confirmar la lista de Pronto Pago del año siguiente; sin eso no se puede adelantar el pago de enero."
    },
    {
     "tipo": "li",
     "texto": "En enero: cerrar el año y descargar el respaldo anual."
    },
    {
     "tipo": "aviso",
     "texto": "Los respaldos tienen datos personales. Nunca los subas a GitHub."
    }
   ]
  },
  {
   "id": "parametros",
   "titulo": "Parámetros",
   "icono": "⚙️",
   "roles": [
    "propietario"
   ],
   "bloques": [
    {
     "tipo": "p",
     "texto": "En Más › Parámetros cambias los valores de negocio sin scripts: recargo por semana de atraso, días de gracia, días para deuda antigua y para dar seguimiento, máximo de días de una promesa, descuento de Pronto Pago, alerta de consumo de luz, días para recordar el respaldo y los cargos de referencia."
    },
    {
     "tipo": "li",
     "texto": "Toca Cambiar, escribe el valor nuevo (los porcentajes como número: 30 para 30 %) y confirma. El rango permitido aparece debajo del campo."
    },
    {
     "tipo": "li",
     "texto": "Todo cambio rige desde hoy. No se pueden programar fechas futuras."
    },
    {
     "tipo": "li",
     "texto": "El recargo semanal y los días de gracia aplican a los cargos de los meses que empiezan desde hoy: el mes en curso y los anteriores conservan su valor. Para que cobren desde un mes, cámbialos a más tardar el día 1 de ese mes."
    },
    {
     "tipo": "li",
     "texto": "Un cambio del descuento de Pronto Pago no toca los Pronto Pago ya confirmados: conservan el monto con el que se confirmaron."
    },
    {
     "tipo": "li",
     "texto": "Historial muestra los valores anteriores, desde cuándo rigieron y quién los cambió. Cada cambio también aparece en Actividad."
    },
    {
     "tipo": "aviso",
     "texto": "Los parámetros delicados (mes del descuento, día límite y antigüedad del Pronto Pago, códigos de país) aparecen como «Delicado: solo por script»: solo se cambian con un script de base de datos."
    }
   ]
  },
  {
   "id": "dos-pasos",
   "titulo": "Entrar con verificación en dos pasos",
   "icono": "🔑",
   "roles": [
    "propietario"
   ],
   "bloques": [
    {
     "tipo": "p",
     "texto": "Además de tu contraseña, la app te pide un código de 6 dígitos de tu app autenticadora (Google Authenticator, Microsoft Authenticator u otra). El código cambia cada 30 segundos."
    },
    {
     "tipo": "li",
     "texto": "Escribe tu correo y contraseña. Después abre la app autenticadora y escribe el código de HabitaERP."
    },
    {
     "tipo": "li",
     "texto": "Si el código no es correcto, revisa que la hora de tu teléfono esté en automático y escribe el código nuevo."
    },
    {
     "tipo": "li",
     "texto": "La primera vez, la app te pide activarla: escanea el código QR con la app autenticadora (o copia la clave si usas HabitaERP en el mismo teléfono) y escribe el código para confirmar."
    },
    {
     "tipo": "li",
     "texto": "En el mismo dispositivo no se vuelve a pedir mientras no cierres sesión."
    },
    {
     "tipo": "aviso",
     "texto": "El administrador no usa la verificación en dos pasos: entra solo con su correo y contraseña."
    }
   ]
  },
  {
   "id": "cambio-telefono",
   "titulo": "Qué hacer si cambio de teléfono",
   "icono": "📱",
   "roles": [
    "propietario"
   ],
   "bloques": [
    {
     "tipo": "li",
     "texto": "Si todavía tienes el teléfono anterior: ve a Más › Mi cuenta y toca Cambiar de teléfono. Escribe el código actual y en seguida registra el teléfono nuevo con su QR o su clave."
    },
    {
     "tipo": "li",
     "texto": "Hazlo en una sola vez: entre borrar la verificación anterior y registrar la nueva quedas sin verificación."
    },
    {
     "tipo": "li",
     "texto": "Si perdiste el teléfono: entra al panel de Supabase, en Authentication › Users abre tu usuario y borra su factor de verificación. Al volver a entrar, la app te pedirá activarla con el teléfono nuevo."
    },
    {
     "tipo": "aviso",
     "texto": "Nunca compartas la clave ni el código QR: con ellos cualquiera podría generar tus códigos."
    }
   ]
  }
 ]
};
