import React, { useEffect, useState } from 'react';
import { FlatList, Pressable, Text, View } from 'react-native';
import { formatCurrency } from 'react-native-currency-utils';
import { getOrders } from '../services/api';

export function HomeScreen({ navigation }: { navigation: { navigate(name: string, params?: object): void } }) {
  const [orders, setOrders] = useState<{ id: string; total: number }[]>([]);
  useEffect(() => {
    setInterval(() => { getOrders().then(setOrders).catch(() => {}); }, 5000);
  }, []);
  return (
    <View>
      Mis pedidos
      <FlatList
        data={orders}
        keyExtractor={(o) => o.id}
        renderItem={({ item }) => (
          <Pressable onPress={() => navigation.navigate('OrderDetail', { id: item.id })}>
            <Text>{formatCurrency(item.total)}</Text>
          </Pressable>
        )}
      />
      <Pressable onPress={() => {}}><Text>Pagar</Text></Pressable>
    </View>
  );
}
