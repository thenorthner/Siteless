// q   = what we ask Google for
// osm = OpenStreetMap tag filters (key, value regex); absent when OSM has no usable tag
const n = (id, label, q, ...osm) => ({ id, label, q, osm });

export const NICHE_GROUPS = [
  { group: 'Food & drink', items: [
    n('restaurant', 'Restaurants', 'restaurant', ['amenity', 'restaurant']),
    n('cafe', 'Cafes', 'cafe', ['amenity', 'cafe']),
    n('fast-food', 'Fast food', 'fast food restaurant', ['amenity', 'fast_food']),
    n('dhaba', 'Dhabas', 'dhaba'),
    n('bakery', 'Bakeries & cake shops', 'bakery cake shop', ['shop', 'bakery|pastry']),
    n('sweets', 'Sweet shops', 'sweet shop mithai', ['shop', 'confectionery']),
    n('caterer', 'Caterers', 'catering service', ['craft', 'caterer']),
    n('tiffin', 'Tiffin services', 'tiffin service'),
  ]},
  { group: 'Health', items: [
    n('doctor', 'Doctors & clinics', 'doctor clinic', ['amenity', 'doctors|clinic']),
    n('dentist', 'Dentists', 'dental clinic', ['amenity', 'dentist']),
    n('physio', 'Physiotherapists', 'physiotherapy clinic', ['healthcare', 'physiotherapist']),
    n('hospital', 'Hospitals & nursing homes', 'hospital nursing home', ['amenity', 'hospital']),
    n('lab', 'Diagnostic labs', 'diagnostic centre pathology lab', ['healthcare', 'laboratory']),
    n('pharmacy', 'Medical stores', 'medical store pharmacy', ['amenity', 'pharmacy']),
    n('ayurveda', 'Ayurveda & homeopathy', 'ayurvedic homeopathic clinic', ['healthcare', 'alternative']),
    n('optician', 'Opticians', 'optical shop', ['shop', 'optician']),
    n('vet', 'Vets', 'veterinary clinic', ['amenity', 'veterinary']),
  ]},
  { group: 'Beauty & fitness', items: [
    n('beauty', 'Beauty parlours', 'beauty parlour', ['shop', 'beauty']),
    n('salon', 'Hair salons & barbers', 'hair salon barber shop', ['shop', 'hairdresser']),
    n('spa', 'Spas & massage', 'spa massage centre', ['shop', 'massage'], ['leisure', 'spa']),
    n('makeup', 'Makeup & mehndi artists', 'bridal makeup mehndi artist'),
    n('tattoo', 'Tattoo studios', 'tattoo studio', ['shop', 'tattoo']),
    n('gym', 'Gyms', 'gym fitness centre', ['leisure', 'fitness_centre']),
    n('yoga', 'Yoga & dance classes', 'yoga dance classes', ['leisure', 'dance']),
  ]},
  { group: 'Home services', items: [
    n('plumber', 'Plumbers', 'plumber', ['craft', 'plumber']),
    n('electrician', 'Electricians', 'electrician', ['craft', 'electrician']),
    n('carpenter', 'Carpenters', 'carpenter', ['craft', 'carpenter|cabinet_maker']),
    n('painter', 'Painters', 'house painter', ['craft', 'painter']),
    n('ac', 'AC & appliance repair', 'AC refrigerator washing machine repair', ['craft', 'hvac'], ['shop', 'appliance']),
    n('pest', 'Pest control', 'pest control service', ['craft', 'pest_control']),
    n('cleaning', 'Cleaning services', 'house cleaning service', ['craft', 'cleaning']),
    n('movers', 'Packers & movers', 'packers and movers', ['office', 'moving_company']),
    n('interior', 'Interior designers', 'interior designer', ['shop', 'interior_decoration']),
    n('contractor', 'Builders & contractors', 'building contractor', ['craft', 'builder'], ['office', 'construction_company']),
    n('architect', 'Architects', 'architect', ['office', 'architect']),
    n('laundry', 'Laundry & dry cleaners', 'laundry dry cleaner', ['shop', 'laundry|dry_cleaning']),
  ]},
  { group: 'Shops', items: [
    n('clothing', 'Clothing & boutiques', 'clothing boutique', ['shop', 'clothes|boutique']),
    n('tailor', 'Tailors', 'tailor', ['shop', 'tailor'], ['craft', 'tailor']),
    n('jeweller', 'Jewellers', 'jewellery shop', ['shop', 'jewelry']),
    n('footwear', 'Shoe shops', 'shoe shop', ['shop', 'shoes']),
    n('grocery', 'Grocery & kirana', 'grocery kirana store', ['shop', 'convenience|supermarket|grocery']),
    n('furniture', 'Furniture shops', 'furniture shop', ['shop', 'furniture']),
    n('electronics', 'Electronics shops', 'electronics shop', ['shop', 'electronics']),
    n('mobile', 'Mobile shops & repair', 'mobile phone shop repair', ['shop', 'mobile_phone']),
    n('computer', 'Computer shops & repair', 'computer laptop shop repair', ['shop', 'computer']),
    n('hardware', 'Hardware & paint shops', 'hardware store', ['shop', 'hardware|doityourself|paint']),
    n('florist', 'Florists & gift shops', 'florist gift shop', ['shop', 'florist|gift']),
    n('books', 'Book & stationery shops', 'book stationery shop', ['shop', 'books|stationery']),
    n('pet', 'Pet shops', 'pet shop', ['shop', 'pet|pet_grooming']),
  ]},
  { group: 'Automotive', items: [
    n('car-repair', 'Car repair', 'car repair garage', ['shop', 'car_repair']),
    n('bike-repair', 'Bike repair', 'motorcycle repair shop', ['shop', 'motorcycle_repair|motorcycle']),
    n('car-wash', 'Car wash & detailing', 'car wash detailing', ['amenity', 'car_wash']),
    n('tyres', 'Tyre shops', 'tyre shop', ['shop', 'tyres']),
    n('driving', 'Driving schools', 'driving school', ['amenity', 'driving_school']),
    n('taxi', 'Taxi & car rental', 'taxi car rental service', ['amenity', 'car_rental|taxi']),
  ]},
  { group: 'Education', items: [
    n('coaching', 'Coaching & tuition', 'coaching centre tuition', ['amenity', 'prep_school|training']),
    n('school', 'Schools', 'private school', ['amenity', 'school']),
    n('playschool', 'Play schools & day care', 'play school day care', ['amenity', 'kindergarten|childcare']),
    n('music', 'Music classes', 'music classes', ['amenity', 'music_school']),
    n('computer-class', 'Computer institutes', 'computer training institute'),
  ]},
  { group: 'Professional services', items: [
    n('lawyer', 'Lawyers', 'lawyer advocate', ['office', 'lawyer']),
    n('ca', 'Accountants & CAs', 'chartered accountant tax consultant', ['office', 'accountant|tax_advisor']),
    n('realtor', 'Property dealers', 'real estate agent property dealer', ['office', 'estate_agent']),
    n('insurance', 'Insurance agents', 'insurance agent', ['office', 'insurance']),
    n('printing', 'Printing & signage', 'printing press flex banner', ['shop', 'copyshop'], ['craft', 'signmaker']),
    n('security', 'Security agencies', 'security guard agency', ['office', 'security']),
  ]},
  { group: 'Travel & events', items: [
    n('hotel', 'Hotels & guest houses', 'hotel guest house', ['tourism', 'hotel|guest_house|motel']),
    n('homestay', 'Homestays', 'homestay', ['tourism', 'apartment|chalet']),
    n('travel', 'Travel agents', 'travel agency', ['shop', 'travel_agency'], ['office', 'travel_agent']),
    n('photographer', 'Photographers', 'photographer photo studio', ['craft', 'photographer'], ['shop', 'photo']),
    n('wedding', 'Wedding planners', 'wedding planner event management', ['shop', 'wedding'], ['office', 'event_management']),
    n('banquet', 'Banquet halls', 'banquet hall marriage palace', ['amenity', 'events_venue']),
  ]},
];

const byId = new Map(NICHE_GROUPS.flatMap(g => g.items).map(i => [i.id, i]));

export function resolveNiche(id, custom) {
  if (id === 'custom') {
    const text = String(custom ?? '').trim().slice(0, 80);
    return text ? { id: 'custom', label: text, q: text, osm: [] } : null;
  }
  return byId.get(id) ?? null;
}
