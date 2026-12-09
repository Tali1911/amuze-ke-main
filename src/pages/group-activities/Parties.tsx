import React from 'react';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import PartiesProgram from '@/components/forms/PartiesProgram';
import SEOHead from '@/components/SEOHead';

const Parties = () => {
  return (
    <>
      <SEOHead
        title="Kids Birthday Parties in Nairobi | Forest Parties | Amuse"
        description="Outdoor birthday parties in Karura Forest or at your home. Facilitator-led games and adventures for ages 2 to 16+. From KES 1,000 per child."
        keywords="kids birthday party Nairobi, outdoor birthday party Nairobi, Karura Forest birthday party, kids party venues Nairobi, birthday party at home Nairobi, teen birthday party Nairobi, toddler birthday party Nairobi, party entertainers Nairobi"
        canonical="https://amusekenya.co.ke/group-activities/parties"
      />
      <div className="min-h-screen bg-background">
        <Navbar />
        
        <div className="pt-20">
          <PartiesProgram />
        </div>
        
        <Footer />
      </div>
    </>
  );
};

export default Parties;
