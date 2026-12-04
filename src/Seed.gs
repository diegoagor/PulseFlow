/**
 * CATÁLOGO INICIAL DE EJERCICIOS — edítalo libremente.
 *
 * Formato de cada ejercicio:   'Nombre'  o  'Nombre|metrica'  o  'Nombre|metrica|objetivo'
 *   metrica: peso_reps | reps | tiempo | distancia_tiempo
 *            (si no la pones, se usa la metrica_default de la modalidad)
 *   objetivo: texto libre, ej. '3 × 6–8' o '5 km'
 *
 * Después de editar, ejecuta syncCatalog() desde el editor de Apps Script:
 * agrega lo que falte y NO duplica ni borra nada. También puedes editar
 * directamente las pestañas "Modalidades" y "Ejercicios" del Sheet
 * (poner activo = FALSE oculta un ejercicio sin borrar su historial).
 */
var SEED_CATALOG = [
  {
    id: 'gym', nombre: 'Gym: pesas y máquinas', metrica: 'peso_reps',
    grupos: {
      'Pecho': ['Press banca con barra|peso_reps|4 × 6–8', 'Press inclinado con mancuernas|peso_reps|3 × 8–10',
        'Press de pecho en máquina|peso_reps|3 × 6–8', 'Aperturas en polea|peso_reps|3 × 12', 'Fondos en paralelas|reps'],
      'Espalda': ['Dominadas|reps', 'Jalón al pecho|peso_reps|3 × 8–10', 'Remo con barra|peso_reps|3 × 8',
        'Remo en máquina|peso_reps|3 × 8–10', 'Remo con mancuerna|peso_reps|3 × 10', 'Peso muerto|peso_reps|3 × 5'],
      'Hombros': ['Press militar con barra|peso_reps|3 × 6–8', 'Press de hombro en máquina|peso_reps|3 × 8–10',
        'Elevaciones laterales|peso_reps|3 × 12–15', 'Face pull|peso_reps|3 × 15'],
      'Brazos': ['Curl con barra|peso_reps|3 × 10', 'Curl martillo|peso_reps|3 × 10–12',
        'Extensión de tríceps en polea|peso_reps|3 × 12', 'Press francés|peso_reps|3 × 10'],
      'Piernas': ['Sentadilla con barra|peso_reps|4 × 5–6', 'Prensa de piernas|peso_reps|3 × 8–10',
        'Peso muerto rumano|peso_reps|3 × 8', 'Extensión de cuádriceps|peso_reps|3 × 12', 'Curl femoral|peso_reps|3 × 12',
        'Zancadas con mancuernas|peso_reps|3 × 10', 'Hip thrust|peso_reps|3 × 10', 'Elevación de gemelos|peso_reps|3 × 15'],
      'Core': ['Plancha|tiempo', 'Crunch en polea|peso_reps|3 × 15', 'Elevación de piernas colgado|reps'],
      'Cardio': ['Cinta|distancia_tiempo', 'Bicicleta estática|distancia_tiempo', 'Remo ergómetro|distancia_tiempo', 'Elíptica|tiempo']
    }
  },
  {
    id: 'casa', nombre: 'Gym en casa', metrica: 'reps',
    grupos: {
      'Tren superior': ['Flexiones', 'Flexiones diamante', 'Fondos en silla', 'Dominadas en barra de puerta',
        'Remo con mancuerna|peso_reps', 'Press de hombro con mancuernas|peso_reps', 'Curl con mancuernas|peso_reps'],
      'Tren inferior': ['Sentadilla', 'Sentadilla goblet|peso_reps', 'Zancadas', 'Puente de glúteos', 'Sentadilla búlgara'],
      'Core': ['Plancha|tiempo', 'Plancha lateral|tiempo', 'Mountain climbers', 'Hollow hold|tiempo'],
      'Cardio': ['Burpees', 'Saltos de comba|tiempo', 'Jumping jacks']
    }
  },
  {
    id: 'crossfit', nombre: 'CrossFit', metrica: 'peso_reps',
    grupos: {
      'Halterofilia': ['Clean', 'Power clean', 'Snatch', 'Clean and jerk', 'Thruster', 'Push press'],
      'Fuerza': ['Back squat', 'Front squat', 'Deadlift', 'Overhead squat'],
      'Gimnásticos': ['Pull-ups|reps', 'Toes to bar|reps', 'Muscle-ups|reps', 'Handstand push-ups|reps',
        'Box jumps|reps', 'Wall balls'],
      'Monoestructural': ['Remo|distancia_tiempo', 'Assault bike|tiempo', 'Double unders|reps', 'Carrera|distancia_tiempo']
    }
  },
  {
    id: 'running', nombre: 'Running / maratón', metrica: 'distancia_tiempo',
    grupos: {
      'Rodaje': ['Rodaje suave', 'Tirada larga', 'Ritmo de maratón'],
      'Calidad': ['Series (intervalos)', 'Tempo / umbral', 'Fartlek', 'Cuestas'],
      'Otros': ['Carrera de competición', 'Técnica de carrera|tiempo'],
      'Fuerza para corredores': ['Sentadilla búlgara|peso_reps', 'Elevación de gemelos|peso_reps',
        'Peso muerto a una pierna|peso_reps']
    }
  },
  {
    id: 'movilidad', nombre: 'Movilidad', metrica: 'tiempo',
    grupos: {
      'Cadera': ['90/90 de cadera', 'Estiramiento de flexores de cadera', 'Rana (aductores)', 'Paloma (glúteo)'],
      'Columna': ['Gato-camello|reps', 'Rotación torácica en cuadrupedia|reps', 'Apertura torácica en el suelo|reps', 'Postura del niño'],
      'Hombros y pecho': ['Dislocaciones con banda|reps', 'Estiramiento de pectoral en puerta', 'Ángeles en la pared|reps'],
      'Piernas y tobillos': ['Estiramiento de isquiotibiales', 'Sentadilla profunda sostenida', 'Movilidad de tobillo en la pared|reps', 'Estiramiento de gemelos'],
      'Activación': ['Dead bug|reps', 'Bird dog|reps', 'Puente de glúteos|reps']
    }
  }
];
