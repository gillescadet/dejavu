// The places of "Pin it", with their real coordinates: a map forgives no invented fact.
// [name, latitude, longitude, continent]
const LIST = [
  ['The Eiffel Tower', 48.858, 2.294, 'Europe'], ['Big Ben', 51.501, -0.125, 'Europe'], ['The Colosseum', 41.89, 12.492, 'Europe'],
  ['The Acropolis of Athens', 37.972, 23.726, 'Europe'], ['The Sagrada Família', 41.404, 2.174, 'Europe'], ['Red Square in Moscow', 55.754, 37.62, 'Europe'],
  ['Santa Claus Village in Lapland', 66.544, 25.847, 'Europe'], ['The geysers of Iceland', 64.314, -20.3, 'Europe'], ['Venice', 45.434, 12.339, 'Europe'],
  ['Loch Ness', 57.323, -4.424, 'Europe'], ['Stonehenge', 51.179, -1.826, 'Europe'], ['Mont Blanc', 45.833, 6.865, 'Europe'],
  ['The Great Pyramid of Giza', 29.979, 31.134, 'Africa'], ['Mount Kilimanjaro', -3.076, 37.353, 'Africa'], ['Victoria Falls', -17.924, 25.857, 'Africa'],
  ['Cape Town', -33.925, 18.424, 'Africa'], ['Marrakesh', 31.626, -7.989, 'Africa'], ['Timbuktu', 16.767, -3.003, 'Africa'], ['Madagascar', -18.9, 47.5, 'Africa'],
  ['The Taj Mahal', 27.175, 78.042, 'Asia'], ['Mount Fuji', 35.361, 138.727, 'Asia'], ['Mount Everest', 27.988, 86.925, 'Asia'],
  ['Angkor Wat', 13.412, 103.867, 'Asia'], ['Dubai', 25.197, 55.274, 'Asia'], ['Petra', 30.329, 35.444, 'Asia'], ['Bali', -8.41, 115.19, 'Asia'],
  ['The Forbidden City in Beijing', 39.916, 116.397, 'Asia'], ['Singapore', 1.29, 103.852, 'Asia'], ['Lake Baikal', 53.5, 108.2, 'Asia'],
  ['The Statue of Liberty', 40.689, -74.045, 'North America'], ['The Golden Gate Bridge', 37.82, -122.479, 'North America'], ['The Grand Canyon', 36.107, -112.113, 'North America'],
  ['Niagara Falls', 43.08, -79.075, 'North America'], ['Hollywood', 34.134, -118.322, 'North America'], ['Las Vegas', 36.115, -115.173, 'North America'],
  ['The pyramid of Chichén Itzá', 20.683, -88.568, 'North America'], ['Havana', 23.136, -82.359, 'North America'], ['The Panama Canal', 9.08, -79.68, 'North America'],
  ['Hawaii', 20.8, -156.33, 'the middle of the Pacific Ocean'], ['Mount Rushmore', 43.879, -103.459, 'North America'], ['Quebec City', 46.813, -71.208, 'North America'],
  ['Machu Picchu', -13.163, -72.545, 'South America'], ['Christ the Redeemer in Rio', -22.952, -43.211, 'South America'], ['Iguazu Falls', -25.695, -54.437, 'South America'],
  ['Easter Island', -27.113, -109.35, 'the middle of the Pacific Ocean'], ['The Galápagos Islands', -0.83, -91.14, 'the Pacific Ocean, near South America'], ['Cape Horn', -55.98, -67.27, 'South America'],
  ['The Sydney Opera House', -33.857, 151.215, 'Oceania'], ['Uluru', -25.344, 131.037, 'Oceania'], ['The Great Barrier Reef', -18.29, 147.7, 'Oceania'],
  ['Hobbiton in New Zealand', -37.872, 175.683, 'Oceania'], ['Tahiti', -17.65, -149.43, 'the middle of the Pacific Ocean'],
];
export const PLACES = LIST.map(([name, lat, lon, continent]) => ({ name, lat, lon, continent }));

// Great-circle distance in kilometres.
export function distance(a, b) {
  const radians = (degrees) => (degrees * Math.PI) / 180;
  const h = Math.sin(radians(b.lat - a.lat) / 2) ** 2 + Math.cos(radians(a.lat)) * Math.cos(radians(b.lat)) * Math.sin(radians(b.lon - a.lon) / 2) ** 2;
  return 12_742 * Math.asin(Math.min(1, Math.sqrt(h)));
}
