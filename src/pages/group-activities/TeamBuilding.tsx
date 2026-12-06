import React from 'react';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import SEOHead from '@/components/SEOHead';
import TeamBuildingProgram from '@/components/forms/TeamBuildingProgram';

const TeamBuilding = () => {
  return (
    <>
      <SEOHead
        title="Team Building in Nairobi | Outdoor & Corporate | Amuse"
        description="Experiential team building in Karura, Ngong and Rowallan for 15 to 400+ people. Half day to overnight, debrief and report included. From KES 1,000."
        keywords="team building Nairobi, corporate team building Kenya, outdoor team building Nairobi, team building Karura Forest, CSR team building Nairobi, team building venues Nairobi, staff retreat Kenya, NGO team building Nairobi"
        canonical="https://amusekenya.co.ke/group-activities/team-building"
      />
      <div className="min-h-screen bg-background">
      <Navbar />
      
      <div className="pt-20">
        <TeamBuildingProgram />
      </div>
      
      <Footer />
    </div>
    </>
  );
};

export default TeamBuilding;