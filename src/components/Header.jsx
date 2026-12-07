import React from 'react';
import { TouchableOpacity, View, Text, Image } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { HeaderStyles } from '../Styles';

export default function Header() {
  const router = useRouter();

  const handleBacktoMain = () => {
    router.replace('/');
  };

  return (
    <SafeAreaView style={HeaderStyles.headerBar}>
      <View style={HeaderStyles.headerContent}>
        <TouchableOpacity onPress={handleBacktoMain}>
          <Image
            source={require('../../assets/SILVER-BEAVERS-LOGO.png')}
            style={HeaderStyles.headerLogo}
          />
        </TouchableOpacity>
        <Text style={HeaderStyles.headerTitle}>SB Cinema</Text>
      </View>
    </SafeAreaView>
  );
}