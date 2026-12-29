import { MAX_OFFERS_PER_NICHE, NicheId, NicheMeta } from '../types';

export const NICHES: NicheMeta[] = [
  {
    id: 'tecnologia',
    label: 'Tecnología',
    shortLabel: 'Tecnología',
    maxSlots: MAX_OFFERS_PER_NICHE,
    featuredImage: '/src/assets/images/niche_tech_headphones_1798523161441.jpg',
    tintHex: '#3B82F6',
    tagline: 'Audio, equipos, accesorios y gadgets por tiempo limitado',
  },
  {
    id: 'comida',
    label: 'Comida',
    shortLabel: 'Comida',
    maxSlots: MAX_OFFERS_PER_NICHE,
    featuredImage: '/src/assets/images/niche_food_burger_1798523161001.jpg',
    tintHex: '#F59E0B',
    tagline: 'Menús del día, repostería y pedidos directos de cocina local',
  },
  {
    id: 'moda',
    label: 'Moda',
    shortLabel: 'Moda',
    maxSlots: MAX_OFFERS_PER_NICHE,
    featuredImage: '/src/assets/images/niche_fashion_sneakers_1798523162252.jpg',
    tintHex: '#A78BFA',
    tagline: 'Calzado, prendas de temporada y liquidaciones de stock',
  },
  {
    id: 'vehiculos',
    label: 'Vehículos',
    shortLabel: 'Vehículos',
    maxSlots: MAX_OFFERS_PER_NICHE,
    featuredImage: '/src/assets/images/niche_vehicle_sedan_1798523160616.jpg',
    tintHex: '#38BDF8',
    tagline: 'Autos verificados, motos, llantas y mantenimiento exprés',
  },
  {
    id: 'servicios',
    label: 'Servicios',
    shortLabel: 'Servicios',
    maxSlots: MAX_OFFERS_PER_NICHE,
    featuredImage: '/src/assets/images/niche_services_camera_1798523161990.jpg',
    tintHex: '#10B981',
    tagline: 'Producción creativa, asesoría, reparaciones y turnos de hoy',
  },
  {
    id: 'hogar',
    label: 'Hogar',
    shortLabel: 'Hogar',
    maxSlots: MAX_OFFERS_PER_NICHE,
    featuredImage: '/src/assets/images/niche_home_lamp_1798523162316.jpg',
    tintHex: '#F97316',
    tagline: 'Iluminación, mobiliario y piezas de diseño para tu espacio',
  },
];

export const NICHE_MAP: Record<NicheId, NicheMeta> = NICHES.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<NicheId, NicheMeta>,
);
